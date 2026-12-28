/**
 * What this browser keeps for someone whose account is going: the push subscription, the desktop
 * app's badge and what is in storage. Drafts and saved state live in memory, gone with the page load.
 */
import { tellDesktop } from '../notifications/desktop'
import { dropDevice } from '../notifications/push'

/** Every key of Echo's own. The theme is this computer's, and stays. */
const OURS = 'echo.'

export async function forgetBrowser() {
  tellDesktop('badge', { count: 0 })
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(OURS)) localStorage.removeItem(key)
    sessionStorage.clear()
  } catch {
    // Storage is blocked, so nothing was kept.
  }
  // The server has dropped the device; a browser that will not let go must not hold up leaving.
  await dropDevice().catch(() => {})
}
