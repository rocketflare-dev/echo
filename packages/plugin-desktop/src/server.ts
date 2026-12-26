/** `desktop`, server half. Its routes are scaffold (`apps/web/src/plugins/desktop/server.ts`). */
import type { ServerPlugin } from '@rocketflare/kit-sdk/plugin-types'
import { type AppIdentity, desktopShared, RETURN_LINK } from './contracts/index'

export { compatResponse } from './compat'
export { signedInPage } from './signed-in-page'

/** For the app `identity` names: nothing else may sign anyone in. */
export const desktopEngine = ({ name }: AppIdentity) =>
  ({
    shared: desktopShared,
    nativeSignIn: [{ name, redirectUri: RETURN_LINK }],
  }) satisfies ServerPlugin<typeof desktopShared>
