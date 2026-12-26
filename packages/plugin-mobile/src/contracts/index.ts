/** `mobile`: the plugin's shared half. The version contract itself is `./client-api`. */
import type { SharedPlugin } from '@rocketflare/kit-contracts/plugins/api'
import { defineRoute } from '@rocketflare/kit-contracts/routes/contract'
import { z } from 'zod'
import { compatResponseSchema } from './client-api'

export * from './bridge'
export * from './client-api'
export * from './preview'
export * from './sign-in'

export const MOBILE_ID = 'mobile'

/** Public, because a phone asks before anyone has signed in. */
export const compatRoute = defineRoute({
  id: 'mobile.compat',
  method: 'GET',
  path: '/api/hooks/mobile/compat',
  auth: 'public',
  response: compatResponseSchema,
})

export const mobileShared = {
  id: MOBILE_ID,
  label: 'Mobile',
  version: '0.1.0',
  config: {
    /**
     * The oldest client API version this server lets in, `x.y.z`. A plain string on purpose: a typo
     * must not stop the app from starting. `../compat.ts` checks it.
     */
    MOBILE_MIN_CLIENT_VERSION: z.string().optional(),
    /** The same for the app's own routes: the oldest `api` of `apps/mobile/identity.ts` let in. */
    MOBILE_MIN_APP_API_VERSION: z.string().optional(),
  },
} as const satisfies SharedPlugin
