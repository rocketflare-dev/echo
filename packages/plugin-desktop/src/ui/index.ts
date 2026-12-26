/** The ENGINE's UI half: wiring only, because it ships in the web app's main bundle. */
import type { UiPlugin } from '@rocketflare/kit-sdk/ui-wiring'
import { desktopShared } from '../contracts/index'

export const desktopUiEngine = {
  shared: desktopShared,
} satisfies Omit<UiPlugin<typeof desktopShared>, 'routes'>
