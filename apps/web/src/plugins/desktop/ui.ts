/** `desktop`, the UI ASSEMBLY. It ships in the MAIN bundle, so it holds wiring only. */
import { withPages } from '@rocketflare/kit-sdk/ui-wiring'
import { desktopUiEngine } from '@rocketflare/plugin-desktop/ui'

/** For a domain's page that draws a frame of another site (docs/app/desktop.md). */
export const desktopPage = { load: () => import('@rocketflare/plugin-desktop/ui/page') }

export const desktopUi = withPages(desktopUiEngine, {
  routes: [],
  // Draws nothing: in the desktop app it passes on the person's notifications, and the menu's colour.
  header: [{ id: 'window', load: () => import('./ui/DesktopWindow') }],
})
