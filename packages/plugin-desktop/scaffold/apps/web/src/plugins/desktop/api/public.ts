/** `/api/hooks/desktop`: what the desktop app may ask before anyone has signed in. */
import { createRouter } from '@rocketflare/kit-sdk/http'
import { type PublicCtx, publicCtx } from '@rocketflare/kit-sdk/public'
import type { CompatResponse } from '@rocketflare/plugin-desktop/contracts'
import { compatResponse, signedInPage } from '@rocketflare/plugin-desktop/server'

export const desktopPublicRouter = createRouter()

desktopPublicRouter.get('/compat', c => {
  const ctx: PublicCtx = publicCtx(c)
  // Short, so that raising the minimum for a security problem reaches people within a minute.
  c.header('Cache-Control', 'public, max-age=60')
  return c.json(compatResponse(ctx.config, ctx.logger) satisfies CompatResponse)
})

desktopPublicRouter.get('/signed-in', c => c.html(signedInPage()))
