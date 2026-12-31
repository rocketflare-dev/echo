/** `desktop`: the plugin's shared half. The version contract itself is `./client-api`. */
import type { SharedPlugin } from '@rocketflare/kit-contracts/plugins/api'
import { defineRoute } from '@rocketflare/kit-contracts/routes/contract'
import { z } from 'zod'
import { compatResponseSchema } from './client-api'

export * from './bridge'
export * from './client-api'
export * from './frame'
export * from './notify'
export * from './sign-in'
export * from './title-bar'

export const DESKTOP_ID = 'desktop'

/** Public, because the app asks before anyone has signed in. */
export const compatRoute = defineRoute({
  id: 'desktop.compat',
  method: 'GET',
  path: '/api/hooks/desktop/compat',
  auth: 'public',
  response: compatResponseSchema,
})

export const desktopShared = {
  id: DESKTOP_ID,
  label: 'Desktop',
  version: '0.1.0',
  config: {
    /**
     * The oldest client API version this server lets in, `x.y.z`. A plain string on purpose: a typo
     * must not stop the app from starting. `../compat.ts` checks it.
     */
    DESKTOP_MIN_CLIENT_VERSION: z.string().optional(),
  },
} as const satisfies SharedPlugin
