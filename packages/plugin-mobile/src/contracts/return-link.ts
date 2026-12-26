/** Where a sign-in comes back to. No import: `expo prebuild` loads this in plain Node. */

/** Where the browser hands the person back. */
export const returnLink = (scheme: string) => `${scheme}://auth`

/** Below the plugin's own public routes: a browser that was not taken to the app gets a page there. */
export const RETURN_PATH = '/api/hooks/mobile/return'

export const verifiedReturnLink = (origin: string) => `${origin}${RETURN_PATH}`

/** The one a build uses: a build for a server that is not verified keeps the scheme. */
export const returnLinkOf = (app: {
  scheme: string
  origin: string
  verifiedOrigins?: readonly string[]
}) =>
  app.verifiedOrigins?.includes(app.origin)
    ? verifiedReturnLink(app.origin)
    : returnLink(app.scheme)
