/** `/api/messaging`, reactions: the paths in `@rocketflare/shared/reactions/index`. */
import { createRouter, type RequestCtx, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import { type SetReaction, setReactionSchema } from '@rocketflare/shared/reactions/index'
import { listReactionPeople, setReaction } from './service'

export const reactionsRouter = createRouter()

const PATH = '/channels/:id/messages/:messageId/reactions'

reactionsRouter.put(PATH, validate('json', setReactionSchema), async c => {
  const ctx: RequestCtx = requestCtx(c)
  return c.json(await setReaction(ctx, ctx.valid<SetReaction>('json')))
})

reactionsRouter.get(PATH, async c => {
  const ctx: RequestCtx = requestCtx(c)
  return c.json({ items: await listReactionPeople(ctx) })
})
