/** Where a sign-in comes back to. No import: the server and the build both read it. */

/**
 * The app listens here, on a port the system picks, only while a sign-in is under way. Not the app's
 * scheme: macOS gives that to an installed app only, so a development build could never sign in.
 */
export const RETURN_LINK = 'http://127.0.0.1/signed-in'

/** An empty page of the app's own origin, where the window trades the code for its session cookie. */
export const SIGNED_IN_PATH = '/api/hooks/desktop/signed-in'
