/**
 * What makes this app yours, with `identity.ts`. Change it, then build again: all of it is built into
 * the app. Nothing secret goes in this file or anywhere in `apps/desktop/`: anyone with the app can
 * read it.
 */
import type { DesktopConfig } from '@rocketflare/plugin-desktop/config'
import { identity } from './identity.ts'

export const desktop: DesktopConfig = {
  ...identity,
  /** The system knows the app by this for good: settle it before the first release. */
  id: 'com.example.rocketflare-desktop',
  version: '0.1.0',
  /** Where the app is deployed. `DESKTOP_ORIGIN` points one build at another server. */
  origin: process.env.DESKTOP_ORIGIN ?? 'https://app.example.com',
  /** Of the few screens the app brings itself: signing in, no connection, an update. */
  colors: {
    light: {
      background: '#f5efee',
      text: '#2b2322',
      muted: '#6a5f5d',
      brand: '#964735',
      onBrand: '#ffffff',
    },
    dark: {
      background: '#1f1a19',
      text: '#f3ecea',
      muted: '#b5a8a5',
      brand: '#d98a76',
      onBrand: '#1f1a19',
    },
  },
  /**
   * Links other apps and messages can open this one with. `rocketflare-desktop://documents` opens that page
   * already; a line here gives a page a shorter one: `rocketflare-desktop:t/123`.
   */
  appLinks: {
    // '/t/:id': '/tickets/:id',
  },
  /** Automatic updates: set this before the first release. `/desktop-release` makes the key. */
  // updates: { url: 'https://downloads.example.com/latest.json', publicKey: '' },
  /** Where to get the newest app by hand. */
  // downloadUrl: 'https://example.com/download',
}
