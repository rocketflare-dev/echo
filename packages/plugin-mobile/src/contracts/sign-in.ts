/**
 * What the phone app and the server must agree on for anyone to sign in: the server's list of return
 * links and the app's own come from here, and the app's `identity.ts` gives both the scheme.
 */
import { PREVIEW_SCHEME } from './preview'

export * from './return-link'

export interface AppIdentity {
  /** What the browser's page calls the app when it asks the person. */
  name: string
  /** The app's own URL scheme, lower case. */
  scheme: string
  /**
   * The https origins the app is deployed at, once the phone app's signing key is known. Sign-in then
   * returns to a link only this app can open, and the scheme counts on a development server only.
   */
  verifiedOrigins?: readonly string[]
  /**
   * The version of the app's own routes and live events, as its phone screens use them (`contract.ts`).
   * An app with none leaves it out.
   */
  api?: string
}

export const PREVIEW_IDENTITY: AppIdentity = { name: 'Rocketflare Preview', scheme: PREVIEW_SCHEME }
