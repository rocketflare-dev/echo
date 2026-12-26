/**
 * The app's name and scheme. The phone app is built with them, and the server signs people in to an
 * app that returns to `<scheme>://auth` and to no other. So after a change, deploy the server and
 * build the app again: a phone with the old scheme can no longer sign in.
 *
 * The server loads this file too: import nothing here.
 */
export const identity: { name: string; scheme: string; verifiedOrigins?: string[]; api: string } = {
  name: 'Echo',
  /** Lower case. Yours alone: another app on the phone may claim the same one. */
  scheme: 'rocketflare-echo',
  /**
   * Before a release: everywhere the app is deployed. Sign-in then returns to a link no other app can
   * claim. First fill in `ids` in `mobile.config.ts`, run `mobile links` and deploy.
   */
  // verifiedOrigins: ['https://app.example.com'],
  /**
   * The version of Echo's own routes and live events, as the native screens use them: `contract.ts` and
   * `docs/app/mobile.md`. It is not the version the stores show.
   */
  api: '1.0.0',
}
