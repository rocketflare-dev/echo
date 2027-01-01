/** `/api/gantry`: the contract is `@rocketflare/shared/gantry`. */
import {
  createRouter,
  RATE_LIMITS_PER_MINUTE,
  rateLimit,
  requestCtx,
  validate,
} from '@rocketflare/kit-sdk/http'
import {
  type GantryAnswer,
  type GantryLink,
  type GantryLinksRequest,
  type GantryNote,
  type GantryUpgrade,
  gantryAnswerSchema,
  gantryLinkSchema,
  gantryLinksRequestSchema,
  gantryNoteSchema,
  gantryUpgradeSchema,
} from '@rocketflare/shared/gantry/index'
import {
  gantryAgain,
  gantryAnswer,
  gantryEnd,
  gantryLinks,
  gantryNote,
  gantryStatus,
  gantryTriage,
  gantryUpgrade,
  gantryWork,
} from './service'

export const gantryRouter = createRouter()

gantryRouter.get('/me', async c => c.json(await gantryStatus(requestCtx(c))))

gantryRouter.post(
  '/links',
  rateLimit({ name: 'gantry-links', limit: RATE_LIMITS_PER_MINUTE.relaxed, window: 60 }),
  validate('json', gantryLinksRequestSchema),
  async c => {
    const ctx = requestCtx(c)
    return c.json(await gantryLinks(ctx, ctx.valid<GantryLinksRequest>('json').urls))
  }
)

gantryRouter.post('/answer', validate('json', gantryAnswerSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await gantryAnswer(ctx, ctx.valid<GantryAnswer>('json')))
})
gantryRouter.post('/note', validate('json', gantryNoteSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await gantryNote(ctx, ctx.valid<GantryNote>('json')))
})
gantryRouter.post('/upgrade', validate('json', gantryUpgradeSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await gantryUpgrade(ctx, ctx.valid<GantryUpgrade>('json')))
})

const OF_A_LINK = {
  '/end': gantryEnd,
  '/again': gantryAgain,
  '/work': gantryWork,
  '/triage': gantryTriage,
}
for (const [path, act] of Object.entries(OF_A_LINK))
  gantryRouter.post(path, validate('json', gantryLinkSchema), async c => {
    const ctx = requestCtx(c)
    return c.json(await act(ctx, ctx.valid<GantryLink>('json')))
  })
