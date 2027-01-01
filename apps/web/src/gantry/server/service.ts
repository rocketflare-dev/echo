/**
 * What is behind a link to Gantry and what its buttons do, each asked with the person's own connection
 * (`@rocketflare/shared/gantry`). Everything here asks `guard` first: never a guest. Nothing is kept.
 */
import type { PersonCtx } from '@rocketflare/kit-sdk/ai'
import { ApiError, BadRequestError } from '@rocketflare/kit-sdk/errors'
import { integrationStanding } from '@rocketflare/kit-sdk/integrations'
import {
  GANTRY_ID,
  GANTRY_NOT_CONNECTED,
  GANTRY_SUBJECT,
  GANTRY_UNAVAILABLE,
  type GantryAnswer,
  type GantryDone,
  type GantryLink,
  type GantryLinks,
  type GantryNote,
  type GantryStatus,
  type GantryThing,
  type GantryUpgrade,
  gantryLink,
} from '@rocketflare/shared/gantry/index'
import { changeGantry, notConnected, Refused, readGantry } from './client'
import {
  answeredSchema,
  begunSchema,
  issueSchema,
  repositorySchema,
  taskSchema,
} from './gantry-api'

const allow = (ctx: PersonCtx) => ctx.guard('read', GANTRY_SUBJECT)

export async function gantryStatus(ctx: PersonCtx): Promise<GantryStatus> {
  allow(ctx)
  const { state, address } = await integrationStanding(ctx, GANTRY_ID)
  return { state, address: address && (URL.parse(address)?.origin ?? null) }
}

/** The workspace's Gantry, for somebody who has connected theirs. */
async function addressFor(ctx: PersonCtx): Promise<string | null> {
  const { state, address } = await gantryStatus(ctx)
  if (state !== 'connected') throw notConnected()
  return address
}

// ----------------------------------------------------------------- Reading

async function readThing(ctx: PersonCtx, url: string): Promise<GantryThing> {
  const { pathname } = new URL(url)
  if (pathname.startsWith('/tasks/'))
    return { url, ...(await readGantry(taskSchema, ctx, 'gantry_get_task', { task: url })) }
  if (/\/issues\/\d+$/.test(pathname)) {
    // Its text on GitHub is not shown, and GitHub need not be asked for it.
    const issue = { issue: url, withText: false }
    return { url, ...(await readGantry(issueSchema, ctx, 'gantry_get_issue', issue)) }
  }
  const repository = { repository: url }
  return {
    url,
    ...(await readGantry(repositorySchema, ctx, 'gantry_get_repository', repository)),
  }
}

/** One for each link, in order, asked at once: Gantry reads one at a time. */
export async function gantryLinks(ctx: PersonCtx, urls: string[]): Promise<GantryLinks> {
  const address = await addressFor(ctx)
  const failures: ApiError[] = []
  const things = await Promise.all(
    urls.map(async (href): Promise<GantryThing | null> => {
      const url = gantryLink(href, address)
      if (!url) return null
      try {
        return await readThing(ctx, url)
      } catch (err) {
        if (!(err instanceof ApiError)) throw err
        failures.push(err)
        return null
      }
    })
  )
  // With none to show, why: the sign-in has ended, or Gantry is away. One it refuses is only not there.
  const away = failures.find(err => err.code === GANTRY_NOT_CONNECTED) ?? failures[0]
  const why = away?.code === GANTRY_NOT_CONNECTED || away?.code === GANTRY_UNAVAILABLE
  if (away && why && things.every(thing => thing === null)) throw away
  return { things }
}

// ---------------------------------------------------------------- Changing

/** The link as Gantry is to be given it: one into this workspace's Gantry, or nothing is called. */
async function pointed(ctx: PersonCtx, href: string): Promise<string> {
  const url = gantryLink(href, await addressFor(ctx))
  if (!url) throw new BadRequestError('This is not a page of your Gantry')
  return url
}

export async function gantryAnswer(
  ctx: PersonCtx,
  { url, stopId, answer }: GantryAnswer
): Promise<GantryDone> {
  const task = await pointed(ctx, url)
  try {
    await changeGantry(ctx, 'gantry_answer', { task, stopId, ...answer })
  } catch (err) {
    if (!(err instanceof Refused) || err.gantryCode !== 'STOP_ANSWERED') throw err
    const by = await readGantry(answeredSchema, ctx, 'gantry_get_task', { task }).catch(() => null)
    throw new Refused(
      err.gantryCode,
      by ? `Already answered by ${by.slice(0, 200)}` : 'Somebody else answered first'
    )
  }
  return { taskUrl: null }
}

export async function gantryNote(ctx: PersonCtx, { url, text }: GantryNote): Promise<GantryDone> {
  await changeGantry(ctx, 'gantry_send_note', { task: await pointed(ctx, url), text })
  return { taskUrl: null }
}

export async function gantryEnd(ctx: PersonCtx, { url }: GantryLink): Promise<GantryDone> {
  await changeGantry(ctx, 'gantry_end_task', { task: await pointed(ctx, url) })
  return { taskUrl: null }
}

const begun = async (ctx: PersonCtx, tool: string, args: Record<string, unknown>) => ({
  taskUrl: begunSchema.parse(await changeGantry(ctx, tool, args)),
})

export const gantryAgain = async (ctx: PersonCtx, { url }: GantryLink): Promise<GantryDone> =>
  begun(ctx, 'gantry_start_again', { task: await pointed(ctx, url) })

export const gantryWork = async (ctx: PersonCtx, { url }: GantryLink): Promise<GantryDone> =>
  begun(ctx, 'gantry_start_issue_work', { issue: await pointed(ctx, url) })

export const gantryUpgrade = async (
  ctx: PersonCtx,
  { url, version }: GantryUpgrade
): Promise<GantryDone> =>
  begun(ctx, 'gantry_start_upgrade', { repository: await pointed(ctx, url), version })

export async function gantryTriage(ctx: PersonCtx, { url }: GantryLink): Promise<GantryDone> {
  await changeGantry(ctx, 'gantry_triage_issue', { issue: await pointed(ctx, url) })
  return { taskUrl: null }
}
