/** `mobile`: the engine for this repository's phone app, with this app's routes attached. */
import { withRoutes } from '@rocketflare/kit-sdk/assembly'
import { mobileEngine } from '@rocketflare/plugin-mobile/server'
import { identity } from '../../../../mobile/identity'

export const mobileServer = withRoutes(mobileEngine(identity), {
  publicMounts: [
    [
      '/api/hooks/mobile',
      () => import('./api/public').then(m => m.mobilePublicRouter),
      // Every phone behind one office or carrier address shares this limit.
      { rateLimit: { max: 600, windowSeconds: 60 } },
    ],
    [
      '/api/hooks/mobile/preview',
      () => import('./api/preview').then(m => m.mobilePreviewRouter),
      { rateLimit: { max: 60, windowSeconds: 60 } },
    ],
  ],
})
