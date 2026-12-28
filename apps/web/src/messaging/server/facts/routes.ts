/** `/api/messaging/chat-facts`: the paths in `@rocketflare/shared/pause-reading/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import { type SetChatFacts, setChatFactsSchema } from '@rocketflare/shared/pause-reading/index'
import { getChatFacts, setChatFacts } from './settings'
import { chatFactSource } from './source'

export const chatFactsRouter = createRouter()

chatFactsRouter.get('/chat-facts', async c => c.json(await getChatFacts(requestCtx(c))))

chatFactsRouter.put('/chat-facts', validate('json', setChatFactsSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await setChatFacts(ctx, ctx.valid<SetChatFacts>('json')))
})

chatFactsRouter.get('/chat-facts/source/:factId', async c =>
  c.json(await chatFactSource(requestCtx(c)))
)
