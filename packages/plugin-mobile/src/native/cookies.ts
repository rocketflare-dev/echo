/**
 * Ends the phone's copy of the session. Android has one cookie store. iOS has two, the app's and the
 * web views', which copy into each other while a web view is open: one left behind would sign the
 * person in again. So the web views' go first.
 */
import { requireNativeModule } from 'expo'
import { Networking, Platform } from 'react-native'

export async function dropCookies(): Promise<void> {
  if (Platform.OS === 'ios') {
    await requireNativeModule<{ clear(): Promise<void> }>('RocketflareWebCookies').clear()
  }
  await new Promise<void>(done => Networking.clearCookies(() => done()))
}
