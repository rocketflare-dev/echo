export * from './return-link'

/** What the server and the desktop app both read, from `apps/desktop/identity.ts`. */
export interface AppIdentity {
  /** What the browser's page calls the app when it asks the person. */
  name: string
  /** The app's own URL scheme, lower case. It opens pages and never signs anyone in. */
  scheme: string
}
