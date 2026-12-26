/** `/api/messaging/echo-oversight`: the paths in `@rocketflare/shared/echo-oversight/index`. */

import { type PaginationQuery, paginationQuerySchema } from '@rocketflare/kit-contracts/pagination'
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type SetEchoOversight,
  setEchoOversightSchema,
} from '@rocketflare/shared/echo-oversight/index'
import { getOversight, listRecordPeople, listRecordThreads, setOversight } from './oversight'

export const oversightRouter = createRouter()

oversightRouter.get('/echo-oversight', async c => c.json(await getOversight(requestCtx(c))))

oversightRouter.put('/echo-oversight', validate('json', setEchoOversightSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await setOversight(ctx, ctx.valid<SetEchoOversight>('json')))
})

oversightRouter.get('/echo-oversight/people', async c =>
  c.json(await listRecordPeople(requestCtx(c)))
)

oversightRouter.get(
  '/echo-oversight/people/:userId',
  validate('query', paginationQuerySchema),
  async c => {
    const ctx = requestCtx(c)
    const query = ctx.valid<PaginationQuery>('query')
    const { person, items, total } = await listRecordThreads(ctx, ctx.uuid('userId'), query)
    return c.json({ ...ctx.page(items, total, query), person })
  }
)
