/**
 * What makes this app yours, with `identity.ts`. Change it, then rebuild: the name, ids, scheme and
 * icons are built into the app. Nothing secret goes in this file or anywhere in `apps/mobile/`:
 * anyone with the app can read it.
 */
import type { MobileConfig } from '@rocketflare/plugin-mobile/native'
import { identity } from './identity.ts'

export const mobile = {
  ...identity,
  /** Where the app is deployed. `EXPO_PUBLIC_ORIGIN` points one build at another server. */
  origin: process.env.EXPO_PUBLIC_ORIGIN ?? 'https://app.example.com',
  colors: {
    background: '#f5efee',
    surface: '#fffdfc',
    text: '#2b2322',
    muted: '#6a5f5d',
    line: '#e2d8d6',
    brand: '#964735',
    onBrand: '#ffffff',
    danger: '#b3261e',
  },
  /**
   * Web pages a native screen replaces. Add yours with its screen in `src/app/`; a tab is written
   * with its folder, `/(tabs)/`.
   */
  nativeRoutes: {
    '/notifications': '/(tabs)/inbox',
    '/chat': '/(tabs)/chat',
    '/chat/:id': '/conversation/:id',
  },
  /** The rest of the web app, listed in the More tab: its own menu is hidden in here. */
  pages: [
    { label: 'Documents', path: '/documents' },
    { label: 'Search', path: '/search' },
    { label: 'Activity', path: '/activity' },
    { label: 'Agents', path: '/agents' },
    { label: 'Settings', path: '/settings' },
    { label: 'Profile', path: '/profile' },
  ],
  /**
   * Links other apps and messages can open this one with, by its scheme. `rocketflare-mobile://documents`
   * opens that web page already; a line here gives a page a shorter one: `rocketflare-mobile:t/123`.
   */
  appLinks: {
    // '/t/:id': '/tickets/:id',
  },
  /** For someone who turns on "Lock the app": how long the app may be away before it asks again. */
  lockAfterSeconds: 60,
  /** How long the inbox, chats and drafts on the phone may be read without a connection. */
  savedForDays: 7,
} satisfies MobileConfig

/** The stores know the app by these for good: settle them before the first upload. */
export const ids = {
  android: 'com.example.rocketflare_mobile',
  ios: 'com.example.rocketflare-mobile',
  /** SHA-256 of every key that signs the Android app: yours, and Google Play's own. For `mobile links`. */
  androidCertificates: [] as string[],
  /** Your Apple team, ten letters and digits. For `mobile links`. */
  appleTeam: '',
}
