/** `/api/fling`: the contract is `@rocketflare/shared/fling`. */
import {
  createRouter,
  RATE_LIMITS_PER_MINUTE,
  rateLimit,
  requestCtx,
  validate,
} from '@rocketflare/kit-sdk/http'
import {
  type FlingCardsRequest,
  type FlingListQuery,
  flingCardsRequestSchema,
  flingFrameQuerySchema,
  flingListQuerySchema,
  flingThumbnailQuerySchema,
} from '@rocketflare/shared/fling/index'
import type { z } from 'zod'
import { flingFrame, unframed } from './frame'
import { flingCards, flingList, flingSite, flingStatus, flingThumbnail } from './service'
import { updatesRouter } from './updates/routes'

export const flingRouter = createRouter()

/** A page of links or of pictures is many requests at once, for one person. */
const limited = (name: string) =>
  rateLimit({ name, limit: RATE_LIMITS_PER_MINUTE.relaxed, window: 60 })

flingRouter.get('/me', async c => c.json(await flingStatus(requestCtx(c))))

flingRouter.get('/sites', validate('query', flingListQuerySchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await flingList(ctx, ctx.valid<FlingListQuery>('query')))
})

flingRouter.get('/sites/:name', async c =>
  c.json(await flingSite(requestCtx(c), c.req.param('name')))
)

flingRouter.post(
  '/cards',
  limited('fling-cards'),
  validate('json', flingCardsRequestSchema),
  async c => {
    const ctx = requestCtx(c)
    return c.json(await flingCards(ctx, ctx.valid<FlingCardsRequest>('json').urls))
  }
)

flingRouter.get(
  '/thumbnail',
  limited('fling-thumbnail'),
  validate('query', flingThumbnailQuerySchema),
  async c => {
    const ctx = requestCtx(c)
    const { site, at } = ctx.valid<z.output<typeof flingThumbnailQuerySchema>>('query')
    const bytes = await flingThumbnail(ctx, site)
    // Theirs alone. With `at`, another picture has another address.
    return c.body(bytes, 200, {
      'Content-Type': 'image/png',
      'Cache-Control': `private, max-age=${at ? 86_400 : 300}`,
    })
  }
)

flingRouter.get('/frame', validate('query', flingFrameQuerySchema), async c => {
  const ctx = requestCtx(c)
  const asked = ctx.valid<z.output<typeof flingFrameQuerySchema>>('query')
  let page = await flingFrame(ctx, asked)
  try {
    ctx.framePage(page.origins)
  } catch {
    page = unframed(asked.site)
    ctx.framePage(page.origins)
  }
  return c.html(page.html, page.status, { 'Cache-Control': 'no-store' })
})

flingRouter.route('/', updatesRouter)
