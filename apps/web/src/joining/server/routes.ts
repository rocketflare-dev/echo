/** `/api/joining`: the paths in `@rocketflare/shared/joining/index`. */
import { createRouter, requestCtx } from '@rocketflare/kit-sdk/http'
import { getWorkspaceDomain, removeWorkspaceDomain } from './domain-settings'

export const joiningRouter = createRouter()

joiningRouter.get('/domain', async c => c.json(await getWorkspaceDomain(requestCtx(c))))

joiningRouter.delete('/domain', async c => {
  await removeWorkspaceDomain(requestCtx(c))
  return c.body(null, 204)
})
