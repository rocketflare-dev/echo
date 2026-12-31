/**
 * A person's flings, asked of Fling with their own connection (`@rocketflare/shared/fling`). Everything
 * here asks `guard` first: never a guest.
 */
import type { PersonCtx } from '@rocketflare/kit-sdk/ai'
import { ApiError, ConflictError, NotFoundError } from '@rocketflare/kit-sdk/errors'
import { type IntegrationPerson, integrationStanding } from '@rocketflare/kit-sdk/integrations'
import {
  FLING_ID,
  FLING_NOT_CONNECTED,
  FLING_SUBJECT,
  type FlingCard,
  type FlingCards,
  type FlingList,
  type FlingListQuery,
  type FlingSite,
  type FlingStatus,
  flingNameSchema,
} from '@rocketflare/shared/fling/index'
import type { z } from 'zod'
import { askFling, readFling } from './client'
import { cardsSchema, type listedSiteSchema, metadataSchema, siteListSchema } from './fling-api'

export const PAGE_SIZE = 30
/** A thumbnail is 200 KB at most by Fling's own rule. */
const THUMBNAIL_MAX_BYTES = 300 * 1024

export const allow = (ctx: PersonCtx) => ctx.guard('read', FLING_SUBJECT)

const notConnected = () =>
  new ConflictError('Connect your Fling account first', FLING_NOT_CONNECTED)
const notThere = () => new NotFoundError('You can’t open this fling')

/** How they stand with the workspace's Fling; its address as an origin. */
export async function standing(person: IntegrationPerson) {
  const found = await integrationStanding(person, FLING_ID)
  const address =
    found.address && URL.canParse(found.address) ? new URL(found.address).origin : null
  return { state: found.state, address }
}

/** What Fling says of itself; null while it does not answer. */
export async function metadata(person: IntegrationPerson) {
  try {
    return await readFling(metadataSchema, person, '/.well-known/fling')
  } catch (err) {
    if (err instanceof ApiError) return null
    throw err
  }
}

export async function flingStatus(ctx: PersonCtx): Promise<FlingStatus> {
  allow(ctx)
  const { state, address } = await standing(ctx)
  const about = state === 'connected' ? await metadata(ctx) : null
  const has = (name: string) => about?.capabilities[name] === true
  return {
    state,
    address,
    sitesDomain: about?.sitesDomain ?? null,
    can: {
      list: has('connectedApps'),
      open: has('embed'),
      updates: has('webhooks') && has('connectedApps'),
    },
  }
}

/** One page of their own flings, or of those shared with them. */
export async function askList(
  person: IntegrationPerson,
  { list, q, cursor }: FlingListQuery,
  init: { signal?: AbortSignal; countsForHealth?: boolean } = {}
) {
  const query = new URLSearchParams({
    ...(q && { q }),
    limit: String(PAGE_SIZE),
    ...(cursor && { cursor }),
  })
  const path = list === 'mine' ? '/api/sites' : '/api/shared'
  const found = await readFling(siteListSchema, person, `${path}?${query}`, init)
  return {
    sites: found.sites.filter(site => site !== null),
    cursor: found.cursor ?? null,
  }
}

export async function flingList(ctx: PersonCtx, asked: FlingListQuery): Promise<FlingList> {
  allow(ctx)
  const [found, about] = await Promise.all([
    askList(ctx, asked),
    // Fling's list of their own does not say whether a fling has a review page.
    asked.list === 'mine' ? metadata(ctx) : null,
  ])
  const comments = about?.capabilities.comments === true
  const item = (site: z.output<typeof listedSiteSchema>): FlingSite => ({
    name: site.name,
    url: site.url,
    review: asked.list === 'mine' ? comments : site.reviewUrl !== undefined,
    owner: asked.list === 'mine' ? null : (site.owner ?? null),
    updatedAt: site.updatedAt,
    thumbnailAt: site.thumbnail?.updatedAt ?? null,
  })
  return { items: found.sites.map(item), cursor: found.cursor }
}

/** One card an address, in order, by one call to Fling. */
async function askCards(person: IntegrationPerson, urls: string[]): Promise<FlingCards['cards']> {
  const { cards } = await readFling(cardsSchema, person, '/api/cards', {
    method: 'POST',
    json: { urls },
  })
  return urls.map((_, i): FlingCard | null => {
    const card = cards[i]
    if (!card) return null
    const { title, reviewUrl, publishedBy, thumbnail, ...rest } = card
    return {
      ...rest,
      title: title ?? null,
      reviewUrl: reviewUrl ?? null,
      publishedBy: publishedBy ?? null,
      thumbnailAt: thumbnail?.updatedAt ?? null,
    }
  })
}

export async function flingCards(ctx: PersonCtx, urls: string[]): Promise<FlingCards> {
  allow(ctx)
  return { cards: await askCards(ctx, urls) }
}

export async function flingSite(ctx: PersonCtx, name: string): Promise<FlingCard> {
  allow(ctx)
  if (!flingNameSchema.safeParse(name).success) throw notThere()
  const { address } = await standing(ctx)
  if (!address) throw notConnected()
  const [card] = await askCards(ctx, [`${address}/sites/${name}`])
  if (!card) throw notThere()
  return card
}

/** Its picture: a small PNG or nothing. None of Fling's headers go with it. */
export async function flingThumbnail(ctx: PersonCtx, name: string): Promise<ArrayBuffer> {
  allow(ctx)
  const res = await askFling(ctx, `/api/sites/${name}/thumbnail`)
  const type = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  if (type !== 'image/png' || Number(res.headers.get('content-length')) > THUMBNAIL_MAX_BYTES) {
    void res.body?.cancel()
    throw notThere()
  }
  const bytes = await res.arrayBuffer()
  if (bytes.byteLength > THUMBNAIL_MAX_BYTES) throw notThere()
  return bytes
}
