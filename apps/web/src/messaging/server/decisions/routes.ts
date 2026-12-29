/** `/api/messaging`, a channel’s decisions: the paths in `@rocketflare/shared/decisions/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type ChangeDecision,
  changeDecisionSchema,
  type DecisionQuery,
  decisionQuerySchema,
  type RecordDecision,
  recordDecisionSchema,
} from '@rocketflare/shared/decisions/index'
import {
  changeDecision,
  listDecisions,
  markedDecisions,
  recordDecision,
  removeDecision,
} from './service'

export const decisionsRouter = createRouter()

decisionsRouter.get('/channels/:id/decisions', validate('query', decisionQuerySchema), async c => {
  const ctx = requestCtx(c)
  const query = ctx.valid<DecisionQuery>('query')
  const { items, total } = await listDecisions(ctx, query)
  return c.json(ctx.page(items, total, query))
})

decisionsRouter.get('/channels/:id/decisions/marks', async c =>
  c.json(await markedDecisions(requestCtx(c)))
)

decisionsRouter.post('/channels/:id/decisions', validate('json', recordDecisionSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await recordDecision(ctx, ctx.valid<RecordDecision>('json')), 201)
})

decisionsRouter.patch(
  '/channels/:id/decisions/:decisionId',
  validate('json', changeDecisionSchema),
  async c => {
    const ctx = requestCtx(c)
    return c.json(await changeDecision(ctx, ctx.valid<ChangeDecision>('json')))
  }
)

decisionsRouter.delete('/channels/:id/decisions/:decisionId', async c => {
  await removeDecision(requestCtx(c))
  return c.body(null, 204)
})
