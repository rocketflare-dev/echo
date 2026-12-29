/** `/api/messaging`, the messages half: the paths in `@rocketflare/shared/messages/index`. */
import { createRouter, type RequestCtx, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import { type AnswerAsk, answerAskSchema } from '@rocketflare/shared/echo-tools/index'
import {
  type EditMessage,
  editMessageSchema,
  type MarkRead,
  type MessageChangesQuery,
  type MessagePageQuery,
  markReadSchema,
  messageChangesQuerySchema,
  messagePageQuerySchema,
  type SendMessage,
  sendMessageSchema,
} from '@rocketflare/shared/messages/index'
import { type Typing, typingSchema } from '@rocketflare/shared/typing/index'
import { answerAsk } from '../echo/ask-person'
import { showAnswer } from '../echo/show'
import { stopEcho } from '../echo/stop'
import { sayTyping } from '../typing'
import {
  deleteMessage,
  editMessage,
  markRead,
  readChanges,
  readMessages,
  sendMessage,
} from './service'

export const messagesRouter = createRouter()

messagesRouter.get('/channels/:id/messages', validate('query', messagePageQuerySchema), async c => {
  const ctx: RequestCtx = requestCtx(c)
  return c.json(await readMessages(ctx, ctx.uuid('id'), ctx.valid<MessagePageQuery>('query')))
})

messagesRouter.get(
  '/channels/:id/changes',
  validate('query', messageChangesQuerySchema),
  async c => {
    const ctx: RequestCtx = requestCtx(c)
    return c.json(await readChanges(ctx, ctx.valid<MessageChangesQuery>('query')))
  }
)

messagesRouter.post('/channels/:id/messages', validate('json', sendMessageSchema), async c => {
  const ctx: RequestCtx = requestCtx(c)
  const input = ctx.valid<SendMessage>('json')
  const { message, created } = await sendMessage(ctx, ctx.uuid('id'), input)
  return c.json(message, created ? 201 : 200)
})

messagesRouter.patch(
  '/channels/:id/messages/:messageId',
  validate('json', editMessageSchema),
  async c => {
    const ctx: RequestCtx = requestCtx(c)
    return c.json(await editMessage(ctx, ctx.valid<EditMessage>('json')))
  }
)

messagesRouter.delete('/channels/:id/messages/:messageId', async c => {
  const ctx: RequestCtx = requestCtx(c)
  return c.json(await deleteMessage(ctx))
})

messagesRouter.post(
  '/channels/:id/messages/:messageId/answer',
  validate('json', answerAskSchema),
  async c => {
    const ctx: RequestCtx = requestCtx(c)
    return c.json(await answerAsk(ctx, ctx.valid<AnswerAsk>('json')))
  }
)

messagesRouter.post('/channels/:id/messages/:messageId/show', async c => {
  const ctx: RequestCtx = requestCtx(c)
  return c.json(await showAnswer(ctx))
})

messagesRouter.post('/channels/:id/messages/:messageId/stop', async c => {
  const ctx: RequestCtx = requestCtx(c)
  return c.json(await stopEcho(ctx))
})

messagesRouter.post('/channels/:id/read', validate('json', markReadSchema), async c => {
  const ctx: RequestCtx = requestCtx(c)
  await markRead(ctx, ctx.valid<MarkRead>('json').seq)
  return c.body(null, 204)
})

messagesRouter.post('/channels/:id/typing', validate('json', typingSchema), async c => {
  const ctx: RequestCtx = requestCtx(c)
  await sayTyping(ctx, ctx.valid<Typing>('json'))
  return c.body(null, 204)
})
