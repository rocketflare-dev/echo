/** What an app tells the engine about itself: the app's `mobile.config.ts`. */

export interface MobileColors {
  background: string
  surface: string
  text: string
  muted: string
  line: string
  brand: string
  onBrand: string
  danger: string
}

export interface MobileConfig {
  name: string
  /** The deployed app's origin, `https://app.example.com`, with no path. */
  origin: string
  /** From `identity.ts`, which the server reads too. */
  scheme: string
  /** From `identity.ts`: with it, a build for one of them signs in by a link only this app can open. */
  verifiedOrigins?: readonly string[]
  /** From `identity.ts`: the version of the app's own routes this build was made with. */
  api?: string
  colors: MobileColors
  /** Web paths a native screen replaces: `{ '/chat/:id': '/conversation/:id' }`. */
  nativeRoutes: Readonly<Record<string, string>>
  /** Shorter links by the app's scheme: `{ '/t/:id': '/tickets/:id' }` makes `acme:t/7` open ticket 7. */
  appLinks?: Readonly<Record<string, string>>
  /** The web pages the More tab lists: the web app's own menu is hidden in the phone app. */
  pages?: readonly { label: string; path: string }[]
  /** Where a unit's own notification types go, as its web half's `notificationLinks` says. */
  notificationLinks?: Readonly<Record<string, (data: Record<string, unknown>) => string | null>>
  /** Where a new version is found: a store page, or wherever the app is handed out. */
  updateUrl?: string
  /** With the lock on, how long the app may be away before it asks again. */
  lockAfterSeconds?: number
  /** How long the inbox, chats and drafts saved on the phone may be used without the server. */
  savedForDays?: number
}

export const LOCK_AFTER_SECONDS = 60
export const SAVED_FOR_DAYS = 7
