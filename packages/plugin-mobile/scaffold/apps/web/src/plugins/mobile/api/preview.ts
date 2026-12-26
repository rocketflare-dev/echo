/** `/api/hooks/mobile/preview`: pairing the Preview app. 404 outside development. */
import { createRouter, validate } from '@rocketflare/kit-sdk/http'
import { publicCtx } from '@rocketflare/kit-sdk/public'
import { redeemPreviewRoute, startPreviewRoute } from '@rocketflare/plugin-mobile/contracts'
import {
  developmentOnly,
  previewStatus,
  redeemPreview,
  startPreview,
} from '@rocketflare/plugin-mobile/server'

export const mobilePreviewRouter = createRouter()

mobilePreviewRouter.use(async (c, next) => {
  // Before the body is read, or a released server would say what is wrong with it.
  developmentOnly(publicCtx(c))
  c.header('Cache-Control', 'no-store')
  await next()
})

mobilePreviewRouter.get('/', c => c.json(previewStatus(publicCtx(c))))

mobilePreviewRouter.post('/start', validate('json', startPreviewRoute.body), async c =>
  c.json(await startPreview(publicCtx(c), c.req.valid('json')))
)

mobilePreviewRouter.post('/redeem', validate('json', redeemPreviewRoute.body), async c =>
  c.json(await redeemPreview(publicCtx(c), c.req.valid('json')))
)
