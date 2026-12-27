/** `/api/messaging/echo-always`: the paths in `@rocketflare/shared/echo-tools/index`. */
import { createRouter, requestCtx } from '@rocketflare/kit-sdk/http'
import { forgetAlways, listAlways } from './always'

export const alwaysRouter = createRouter()

alwaysRouter.get('/echo-always', async c => c.json(await listAlways(requestCtx(c))))

alwaysRouter.delete('/echo-always/:id', async c => {
  await forgetAlways(requestCtx(c))
  return c.body(null, 204)
})
