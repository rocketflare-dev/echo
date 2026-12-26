/**
 * What a sign-in needs of the main activity when Android has stopped the app while its browser was
 * open. No import, so that an app outside this package's workspace can use it too.
 *
 * - Android starts the app again as it was first opened, and gives the return link before any
 *   JavaScript runs. Expo drops one that comes that early, and React Native reads only the link the
 *   app was opened with: so the latest link becomes that one.
 * - The browser tab outlives the app, and Android shows it again in place of the next sign-in, whose
 *   answer then never matches: so an app that starts closes the tab an earlier one left.
 */
const SIGN_IN = `
  override fun onNewIntent(intent: android.content.Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
  }

  override fun onPostCreate(savedInstanceState: Bundle?) {
    super.onPostCreate(savedInstanceState)
    getSystemService(android.app.ActivityManager::class.java).appTasks
      .filter { it.taskInfo?.baseIntent?.component?.className == "expo.modules.webbrowser.BrowserProxyActivity" }
      .forEach { it.finishAndRemoveTask() }
  }
`
const CLASS = /^class MainActivity : ReactActivity\(\) \{$/m

/** Throws when Expo's template has changed: a silent miss loses the sign-in. */
export function editMainActivity(kotlin: string): string {
  if (kotlin.includes(SIGN_IN)) return kotlin
  if (!CLASS.test(kotlin) || /fun (onNewIntent|onPostCreate)\b/.test(kotlin)) {
    throw new Error('main-activity: MainActivity.kt is not the one this edits')
  }
  return kotlin.replace(CLASS, match => match + SIGN_IN)
}
