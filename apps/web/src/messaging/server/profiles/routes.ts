/** `/api/messaging`, the profiles half: the path in `@rocketflare/shared/profiles/index`. */
import { createRouter, requestCtx } from '@rocketflare/kit-sdk/http'
import { getProfile } from './service'

export const profilesRouter = createRouter()

profilesRouter.get('/people/:userId', async c => {
  const ctx = requestCtx(c)
  return c.json(await getProfile(ctx, ctx.uuid('userId')))
})
