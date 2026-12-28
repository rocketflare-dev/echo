/** `/api/messaging`, the blocking half: the paths in `@rocketflare/shared/blocking/index`. */
import { createRouter, requestCtx } from '@rocketflare/kit-sdk/http'
import type { Blocks } from '@rocketflare/shared/blocking/index'
import { blockPerson, listBlocks, unblockPerson } from './service'

export const blockingRouter = createRouter()

blockingRouter.get('/blocks', async c =>
  c.json({ items: await listBlocks(requestCtx(c)) } satisfies Blocks)
)

blockingRouter.put('/blocks/:userId', async c => {
  const ctx = requestCtx(c)
  await blockPerson(ctx, ctx.uuid('userId'))
  return c.body(null, 204)
})

blockingRouter.delete('/blocks/:userId', async c => {
  const ctx = requestCtx(c)
  await unblockPerson(ctx, ctx.uuid('userId'))
  return c.body(null, 204)
})
