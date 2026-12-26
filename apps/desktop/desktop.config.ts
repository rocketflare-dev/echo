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
  id: 'dev.rocketflare.echo.desktop',
  version: '0.1.0',
  /** Where the app is deployed. `DESKTOP_ORIGIN` points one build at another server. */
  origin: process.env.DESKTOP_ORIGIN ?? 'https://echo.rocketflare.dev',
  /** Of the few screens the app brings itself: signing in, no connection, an update. */
  colors: {
    light: {
      background: '#f2f3ef',
      text: '#2d2f26',
      muted: '#64665d',
      brand: '#5e6b13',
      onBrand: '#fbfcfa',
    },
    dark: {
      background: '#141611',
      text: '#eeefeb',
      muted: '#a7a9a0',
      brand: '#a9b675',
      onBrand: '#191d0b',
    },
  },
  /**
   * Links other apps and messages can open this one with. `rocketflare-echo-desktop://mentions` opens that page
   * already; a line here gives a page a shorter one: `rocketflare-echo-desktop:t/123`.
   */
  appLinks: {
    // '/t/:id': '/tickets/:id',
  },
  /** Automatic updates (`docs/app/desktop.md`). Another key would cut off every installed app. */
  updates: {
    url: 'https://github.com/rocketflare-dev/echo/releases/latest/download/latest.json',
    publicKey:
      'dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDMzM0UzNTgyRjczNDI4OTkKUldTWktEVDNnalUrTSsyM0ZEbThtMCtsQnU4dk01TFg1VUhlR3cvTUwxRURZV1BIYlB6ampHRnIK',
  },
  /** Where to get the newest app by hand. */
  downloadUrl: 'https://github.com/rocketflare-dev/echo/releases/latest',
}
