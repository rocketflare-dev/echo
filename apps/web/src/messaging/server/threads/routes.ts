/** `/api/messaging`, threads: the paths in `@rocketflare/shared/threads/index`. */
import { createRouter, type RequestCtx, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type MarkRead,
  type MessagePageQuery,
  markReadSchema,
  messagePageQuerySchema,
} from '@rocketflare/shared/messages/index'
import { markThreadRead, readThread } from './service'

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
