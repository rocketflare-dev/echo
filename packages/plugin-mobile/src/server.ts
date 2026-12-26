/** `mobile`, server half. Its routes are scaffold (`apps/web/src/plugins/mobile/server.ts`). */
import type { ServerPlugin } from '@rocketflare/kit-sdk/plugin-types'
import {
  type AppIdentity,
  mobileShared,
  PREVIEW_IDENTITY,
  returnLink,
  verifiedReturnLink,
} from './contracts/index'

export { compatResponse } from './compat'
export { developmentOnly, previewStatus, redeemPreview, startPreview } from './preview'
export { returnPage } from './return-page'

/** For the app `identity` names, and in development for Preview. Nothing else may sign anyone in. */
export const mobileEngine = ({ name, scheme, verifiedOrigins = [] }: AppIdentity) =>
  ({
    shared: mobileShared,
    nativeSignIn: [
      ...verifiedOrigins.map(origin => ({ name, redirectUri: verifiedReturnLink(origin) })),
      // Any app on a phone can claim a scheme, so a verified link leaves it to development.
      {
        name,
        redirectUri: returnLink(scheme),
        ...(verifiedOrigins.length > 0 && { developmentOnly: true }),
      },
      {
        name: PREVIEW_IDENTITY.name,
        redirectUri: returnLink(PREVIEW_IDENTITY.scheme),
        developmentOnly: true,
      },
    ],
  }) satisfies ServerPlugin<typeof mobileShared>
