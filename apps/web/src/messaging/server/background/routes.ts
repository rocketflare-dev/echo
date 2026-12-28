/** `/api/messaging/background-work`: the path in `@rocketflare/shared/background-work/index`. */
import { type PaginationQuery, paginationQuerySchema } from '@rocketflare/kit-contracts/pagination'
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import { type ReadNow, readNowSchema } from '@rocketflare/shared/background-work/index'
import { listBackgroundWork, readNow } from './work'

export const backgroundRouter = createRouter()

backgroundRouter.get('/background-work', validate('query', paginationQuerySchema), async c => {
  const ctx = requestCtx(c)
  const query = ctx.valid<PaginationQuery>('query')
  const { items, total, waiting } = await listBackgroundWork(ctx, query)
  return c.json({ ...ctx.page(items, total, query), waiting })
})

backgroundRouter.post('/background-work/read-now', validate('json', readNowSchema), async c => {
  const ctx = requestCtx(c)
  await readNow(ctx, ctx.valid<ReadNow>('json'))
  return c.json({ queued: true }, 202)
})
