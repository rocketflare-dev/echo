/**
 * The app's name and scheme. The desktop app is built with them, and the server signs people in to an
 * app by this name.
 *
 * The server loads this file too: import nothing here.
 */
export const identity = {
  name: 'Rocketflare',
  /** Lower case. Yours alone: `<scheme>://documents` opens that page in the app. */
  scheme: 'rocketflare-desktop',
}
