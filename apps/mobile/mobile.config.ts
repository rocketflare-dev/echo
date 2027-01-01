/**
 * What makes this app yours, with `identity.ts`. Change it, then rebuild: the name, ids, scheme and
 * icons are built into the app. Nothing secret goes in this file or anywhere in `apps/mobile/`:
 * anyone with the app can read it.
 */
import type { MobileConfig } from '@rocketflare/plugin-mobile/native'
import { identity } from './identity.ts'

/** The stores know the app by these for good: settle them before the first upload. */
export const ids = {
  android: 'dev.rocketflare.echo',
  ios: 'dev.rocketflare.echo',
  /** SHA-256 of every key that signs the Android app: yours, and Google Play's own. For `mobile links`. */
  androidCertificates: [
    // The upload key: `~/.config/echo-android/upload.keystore` on the owner's machine.
    '41:19:AA:DD:15:8C:A1:9C:3E:60:CC:98:53:07:13:42:C6:3A:E5:70:F6:40:30:E6:C8:E8:33:CE:76:32:D0:44',
  ] as string[],
  /** Your Apple team, ten letters and digits. For `mobile links`. */
  appleTeam: '42RKYP7N55',
}

export const mobile = {
  ...identity,
  /** Where the app is deployed. `EXPO_PUBLIC_ORIGIN` points one build at another server. */
  origin: process.env.EXPO_PUBLIC_ORIGIN ?? 'https://echo.rocketflare.dev',
  /**
   * The Update button opens it. Google Play lets an app from it be updated from nowhere else. An iPhone has no
   * button until Echo is in the App Store: Apple refuses an app that names another store.
   */
  updateUrl:
    process.env.EXPO_OS === 'ios'
      ? undefined
      : `https://play.google.com/store/apps/details?id=${ids.android}`,
  colors: {
    background: '#f2f3ef',
    surface: '#fdfefc',
    text: '#2d2f26',
    muted: '#64665d',
    line: '#d8dad3',
    brand: '#5e6b13',
    onBrand: '#fbfcfa',
    danger: '#b3261e',
  },
  /**
   * Web pages a native screen replaces. Add yours with its screen in `src/app/`; a tab is written
   * with its folder, `/(tabs)/`.
   */
  nativeRoutes: {
    '/channels/:id': '/conversation/:id',
    '/ask-echo': '/conversation/echo',
  },
  /** The rest of the web app, listed in the More tab: its own menu is hidden in here. */
  pages: [
    { label: 'Browse channels', path: '/channels?view=browse' },
    { label: 'Create a channel', path: '/channels?view=new' },
    { label: 'New direct message', path: '/channels?view=dm' },
    { label: 'Notifications', path: '/notifications' },
    { label: 'Notification settings', path: '/notification-settings' },
    { label: 'Profile', path: '/profile' },
    { label: 'Settings', path: '/settings' },
  ],
  /**
   * Links other apps and messages can open this one with, by its scheme. `rocketflare-echo://documents`
   * opens that web page already; a line here gives a page a shorter one: `rocketflare-echo:t/123`.
   */
  appLinks: {
    // '/t/:id': '/tickets/:id',
  },
  /** For someone who turns on "Lock the app": how long the app may be away before it asks again. */
  lockAfterSeconds: 60,
  /** How long the inbox, chats and drafts on the phone may be read without a connection. */
  savedForDays: 7,
} satisfies MobileConfig
