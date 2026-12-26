/** `/api/hooks/mobile`: what a phone may ask before anyone has signed in. */
import { createRouter } from '@rocketflare/kit-sdk/http'
import { type PublicCtx, publicCtx } from '@rocketflare/kit-sdk/public'
import type { CompatResponse } from '@rocketflare/plugin-mobile/contracts'
import { compatResponse, returnPage } from '@rocketflare/plugin-mobile/server'
import { identity } from '../../../../../mobile/identity'

export const mobilePublicRouter = createRouter()

mobilePublicRouter.get('/compat', c => {
  const ctx: PublicCtx = publicCtx(c)
  // Short, so that raising the minimum for a security problem reaches phones within a minute.
  c.header('Cache-Control', 'public, max-age=60')
  return c.json(compatResponse(ctx.config, ctx.logger, identity) satisfies CompatResponse)
})

mobilePublicRouter.get('/return', c => c.html(returnPage(identity.name)))
