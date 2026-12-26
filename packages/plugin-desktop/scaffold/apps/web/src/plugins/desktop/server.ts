/** `desktop`: the engine for this repository's desktop app, with this app's routes attached. */
import { withRoutes } from '@rocketflare/kit-sdk/assembly'
import { desktopEngine } from '@rocketflare/plugin-desktop/server'
import { identity } from '../../../../desktop/identity'

export const desktopServer = withRoutes(desktopEngine(identity), {
  publicMounts: [
    [
      '/api/hooks/desktop',
      () => import('./api/public').then(m => m.desktopPublicRouter),
      // Everyone behind one office address shares this limit.
      { rateLimit: { max: 600, windowSeconds: 60 } },
    ],
  ],
})
