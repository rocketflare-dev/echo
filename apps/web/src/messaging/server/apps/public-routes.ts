/**
 * `/api/hooks/messaging/apps`, for an app and its key (`@rocketflare/shared/apps`): no session. Echo's own API
 * answers in the kit's envelope; the Slack-style address answers as Slack's incoming webhooks do, in words. So
 * do the addresses a service's own webhooks are pasted with, where the key is what proves the sender.
 */
import { tenantDatabase } from '@rocketflare/kit-sdk/db'
import { ForbiddenError, RateLimitedError, UnauthorizedError } from '@rocketflare/kit-sdk/errors'
import { createRouter, rateLimit, validate } from '@rocketflare/kit-sdk/http'
import { publicCtx } from '@rocketflare/kit-sdk/public'
import {
  APP_KEY_REFUSED,
  APP_POSTS_A_MINUTE,
  deletePostQuerySchema,
  messageKeySchema,
  postSchema,
} from '@rocketflare/shared/apps/index'
import type { AppService } from '@rocketflare/shared/apps/services'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import type { Context } from 'hono'
import { type FoundApp, findByKey } from './keys'
import { type AppCtx, appMe, deleteAsApp, postAsApp, postToEach } from './post'
import type { ServiceCard } from './services/common'
import { readFling } from './services/fling'
import { readGitHub } from './services/github'
import { readLinear } from './services/linear'
import { readSlack, slackPayload } from './slack'
import type { Written } from './words'

export const appsPublicRouter = createRouter()

type Ctx = Parameters<typeof publicCtx>[0]

interface Caller {
  app: FoundApp
  ctx: AppCtx
}

/** The app whose key this is, within its own limit; null for any key that is not accepted. */
async function callerOf(c: Context, key: string): Promise<Caller | null> {
  const caller = await findCaller(c, key)
  if (caller) await withinLimit(c, caller.app)
  return caller
}

async function withinLimit(c: Context, app: FoundApp) {
  const limit = rateLimit({
    name: 'app-posts',
    limit: APP_POSTS_A_MINUTE,
    window: 60,
    key: () => app.id,
  })
  await limit(c as Ctx, async () => {})
}

async function findCaller(c: Context, key: string): Promise<Caller | null> {
  const open = publicCtx(c as Ctx)
  const app = await findByKey(open.db, key)
  if (!app) return null
  const { tenantId } = app
  const ctx: AppCtx = {
    tenantId,
    db: tenantDatabase(open.db, tenantId),
    config: open.config,
    logger: open.logger,
    env: open.env,
    platform: open.platform,
    units: open.units,
    contracts: open.contracts,
    actor: open.actor,
    realtime: { defer: open.defer, hub: open.platform.realtime },
    defer: open.defer,
    enqueue: open.enqueue,
    storage: open.storage,
    nudge: (entity, id) => open.defer(() => open.nudge(tenantId, entity, id)),
    notFound: open.notFound,
  }
  return { app, ctx }
}

// Kept by request, so that the key is checked before a body is read.
const callers = new WeakMap<Request, Caller>()

appsPublicRouter.use('/v1/*', async (c, next) => {
  const key = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1] ?? ''
  const caller = await callerOf(c, key)
  if (!caller) throw new UnauthorizedError('That key is not accepted', APP_KEY_REFUSED)
  callers.set(c.req.raw, caller)
  await next()
})

const callerFor = (c: Context): Caller => {
  const caller = callers.get(c.req.raw)
  if (!caller) throw new UnauthorizedError('That key is not accepted', APP_KEY_REFUSED)
  return caller
}

appsPublicRouter.get('/v1/me', async c => {
  const { app, ctx } = callerFor(c)
  return c.json(await appMe(ctx, app))
})

appsPublicRouter.post('/v1/messages', validate('json', postSchema), async c => {
  const { app, ctx } = callerFor(c)
  const posted = await postAsApp(ctx, app, c.req.valid('json') as Written)
  return c.json(posted, posted.created ? 201 : 200)
})

appsPublicRouter.delete('/v1/messages/:key', validate('query', deletePostQuerySchema), async c => {
  const { app, ctx } = callerFor(c)
  const key = messageKeySchema.safeParse(c.req.param('key'))
  const { channel } = c.req.valid('query') as { channel?: string }
  if (key.success) await deleteAsApp(ctx, app, key.data, channel)
  return c.body(null, 204)
})

appsPublicRouter.post('/slack', async c => {
  try {
    const caller = await callerOf(c, c.req.query('key') ?? '')
    if (!caller) return c.text('no_service', 404)
    const payload = await slackPayload(c.req.raw)
    const read = payload === undefined ? 'invalid_payload' : readSlack(payload)
    if (typeof read === 'string') return c.text(read, 400)
    const post = postSchema.safeParse({
      text: read.text?.slice(0, MESSAGE_BODY_MAX),
      card: read.card,
    })
    if (!post.success) return c.text('invalid_payload', 400)
    await postToEach(caller.ctx, caller.app, post.data)
    return c.text('ok')
  } catch (err) {
    // `Retry-After` is set already.
    if (err instanceof RateLimitedError) return c.text('rate_limited', 429)
    if (err instanceof ForbiddenError) return c.text('channel_refused', 403)
    throw err
  }
})

/**
 * A service's own webhooks. 200 for whatever is not posted, a refusal included, so that the service never
 * switches the webhook off. Only what is to be posted counts against the app's limit: most of a busy
 * repository's deliveries are not.
 */
function serviceRoute(
  service: AppService,
  read: (request: Request, payload: unknown, chosen: readonly string[]) => ServiceCard | null
) {
  appsPublicRouter.post(`/${service}`, async c => {
    const caller = await findCaller(c, c.req.query('key') ?? '')
    if (caller?.app.service !== service) return c.text('no_service', 404)
    const found = read(c.req.raw, await slackPayload(c.req.raw), caller.app.events)
    if (!found || !caller.app.events.includes(found.event)) return c.text('ok')
    const post = postSchema.safeParse({ key: found.key, card: found.card })
    if (!post.success) return c.text('ok')
    try {
      await withinLimit(c, caller.app)
      await postToEach(caller.ctx, caller.app, post.data, {
        onlyChange: !found.makes,
        keeps: found.keeps,
        asOf: found.asOf,
        final: found.final,
        ends: found.ends,
      })
    } catch (err) {
      if (!(err instanceof RateLimitedError || err instanceof ForbiddenError)) throw err
    }
    return c.text('ok')
  })
}

serviceRoute('github', (request, payload, chosen) =>
  readGitHub(request.headers.get('X-GitHub-Event') ?? '', payload, chosen)
)
serviceRoute('linear', (_, payload) => readLinear(payload))
serviceRoute('fling', (_, payload) => readFling(payload))
