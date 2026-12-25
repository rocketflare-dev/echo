/** `/api/messaging`, threads: the paths in `@rocketflare/shared/threads/index`. */
import { createRouter, type RequestCtx, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type MarkRead,
  type MessagePageQuery,
  markReadSchema,
  messagePageQuerySchema,
} from '@rocketflare/shared/messages/index'
import { type ThreadListQuery, threadListQuerySchema } from '@rocketflare/shared/threads/index'
import { listThreads, markThreadRead, readThread } from './service'

export const threadsRouter = createRouter()

const PATH = '/channels/:id/messages/:messageId/thread'

threadsRouter.get(PATH, validate('query', messagePageQuerySchema), async c => {
  const ctx: RequestCtx = requestCtx(c)
  return c.json(await readThread(ctx, ctx.valid<MessagePageQuery>('query')))
})

threadsRouter.post(`${PATH}/read`, validate('json', markReadSchema), async c => {
  const ctx: RequestCtx = requestCtx(c)
  await markThreadRead(ctx, ctx.valid<MarkRead>('json').seq)
  return c.body(null, 204)
})

threadsRouter.get('/threads', validate('query', threadListQuerySchema), async c => {
  const ctx = requestCtx(c)
  const query = ctx.valid<ThreadListQuery>('query')
  const { items, total } = await listThreads(ctx, query)
  return c.json(ctx.page(items, total, query))
})
