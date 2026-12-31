/**
 * A fling's updates in a channel: an app of messaging's (docs/app/apps.md), and a webhook on the fling that posts
 * to it. Nothing of the two together is stored: a webhook of ours is known by the key in its address. Fling is
 * asked as the person, and only the fling's owners may see or change its webhooks. Neither a key nor a webhook's
 * address ever leaves here.
 */
import { ApiError, ConflictError, ForbiddenError } from '@rocketflare/kit-sdk/errors'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { requestIntegrations } from '@rocketflare/kit-sdk/integrations'
import { APP_NAME_MAX, APP_NOT_YOURS, type App } from '@rocketflare/shared/apps/index'
import {
  type AddFlingUpdates,
  FLING_ID,
  FLING_SUBJECT,
  FLING_UNAVAILABLE,
  type FlingUpdates,
} from '@rocketflare/shared/fling/index'
import { z } from 'zod'
import { appsOfKeys, createApp, revokeApp } from '../../../messaging/public'
import { flingFailure } from '../client'

const HOOK = '/api/hooks/messaging/apps/fling'

/** Fling's events behind each of ours (`APP_SERVICES.fling`). */
const FLING_EVENTS: Record<string, string[]> = {
  publishes: ['version.live'],
  comments: ['comment.created', 'comment.resolved'],
  suggestions: [
    'suggestion.created',
    'suggestion.removed',
    'suggestion.rejected',
    'suggestion.taken',
  ],
  responses: ['response.created', 'response.updated'],
}

const webhooksSchema = z.object({
  webhooks: z.array(z.object({ id: z.string(), url: z.string(), active: z.boolean() })),
})

const unavailable = () =>
  new ApiError(502, 'Fling did not answer. Try again in a moment.', FLING_UNAVAILABLE)

/** One of Fling's tools. A refusal comes with its words, which are read here and go no further. */
async function tool(ctx: RequestCtx, name: string, args: Record<string, unknown>) {
  try {
    const answer = await requestIntegrations(ctx).mcp(FLING_ID).callTool(name, args)
    if (!answer.isError) return { refused: null, content: answer.structuredContent }
    return { refused: JSON.stringify(answer.content ?? ''), content: undefined }
  } catch (err) {
    // An older Fling has no webhooks, and a workspace may have MCP servers turned off.
    const code = (err as { code?: unknown }).code
    if (code === 'mcp_tool_not_found' || code === 'mcp_not_allowed')
      return { refused: '', content: undefined }
    throw flingFailure(err)
  }
}

interface Ours {
  webhookId: string
  active: boolean
  app: App
}

/** The fling's webhooks that post to apps here which the caller may see. Null: Fling would not say. */
async function webhooksHere(ctx: RequestCtx, name: string): Promise<Ours[] | null> {
  const answer = await tool(ctx, 'fling_webhooks', { name })
  if (answer.refused !== null) return null
  const read = webhooksSchema.safeParse(answer.content)
  if (!read.success) throw unavailable()
  const { origin } = new URL(ctx.config.APP_URL)
  const here = read.data.webhooks.flatMap(hook => {
    const url = URL.parse(hook.url)
    const key = url?.origin === origin && url.pathname === HOOK && url.searchParams.get('key')
    return key ? [{ webhookId: hook.id, active: hook.active, key }] : []
  })
  const apps = await appsOfKeys(
    ctx,
    here.map(one => one.key)
  )
  return here.flatMap(({ webhookId, active }, i) => {
    const app = apps[i]
    return app?.service === FLING_ID ? [{ webhookId, active, app }] : []
  })
}

function updates(found: Ours[] | null): FlingUpdates {
  if (!found) return { canAdd: false, items: [] }
  const apps = new Map(found.map(one => [one.app.id, one.app]))
  return {
    canAdd: true,
    items: [...apps.values()].map(app => ({
      appId: app.id,
      channels: app.channels.map(({ id, name }) => ({ id, name })),
      events: app.events,
      canRemove: app.canRevoke,
      stopped: found.every(one => one.app.id !== app.id || !one.active),
    })),
  }
}

export async function flingUpdates(ctx: RequestCtx, name: string): Promise<FlingUpdates> {
  ctx.guard('read', FLING_SUBJECT)
  return updates(await webhooksHere(ctx, name))
}

const notOwner = () => new ForbiddenError('Only the fling’s owners can change its updates')

export async function addFlingUpdates(
  ctx: RequestCtx,
  name: string,
  { channelId, events }: AddFlingUpdates
): Promise<FlingUpdates> {
  ctx.guard('read', FLING_SUBJECT)
  if (!(await webhooksHere(ctx, name))) throw notOwner()
  const { app, serviceUrl } = await createApp(ctx, {
    name: `Fling: ${name}`.slice(0, APP_NAME_MAX),
    channelIds: [channelId],
    service: FLING_ID,
    events,
  })
  try {
    const added = await tool(ctx, 'fling_webhook_add', {
      name,
      url: serviceUrl,
      events: events.flatMap(event => FLING_EVENTS[event] ?? []),
    })
    if (added.refused !== null) {
      if (/at most \d+ webhooks/i.test(added.refused))
        throw new ConflictError(
          'This fling has as many webhooks as Fling allows. Remove one in Fling first.',
          'fling_webhooks_full'
        )
      throw new ApiError(502, 'Fling would not send updates to Echo', FLING_UNAVAILABLE)
    }
  } catch (err) {
    await revokeApp(ctx, app.id)
    throw err
  }
  return updates(await webhooksHere(ctx, name))
}

export async function removeFlingUpdates(
  ctx: RequestCtx,
  name: string,
  appId: string
): Promise<FlingUpdates> {
  ctx.guard('read', FLING_SUBJECT)
  const found = await webhooksHere(ctx, name)
  if (!found) throw notOwner()
  const theirs = found.filter(one => one.app.id === appId)
  // Before Fling is touched: the webhook goes only where the app can follow it.
  if (theirs.some(one => !one.app.canRevoke))
    ctx.forbidden('You cannot revoke this app', APP_NOT_YOURS)
  for (const { webhookId } of theirs) {
    const removed = await tool(ctx, 'fling_webhook_remove', { name, id: webhookId })
    if (removed.refused === null) continue
    // Gone already is as good as removed.
    const left = await webhooksHere(ctx, name)
    if (!left || left.some(one => one.webhookId === webhookId)) throw unavailable()
  }
  await revokeApp(ctx, appId, FLING_ID)
  return updates(await webhooksHere(ctx, name))
}
