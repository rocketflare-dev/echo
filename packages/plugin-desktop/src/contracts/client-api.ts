/**
 * The client API version: what the desktop app and the server agree on. It covers the bridge and every
 * route the app itself calls, and it is the plugin's own number, not the kit's.
 *
 * Server first: a server answers the current major and the one before it. `minimum` is raised by a
 * person once the new app is live (or at once for a security problem), never by a deploy.
 */
import { z } from 'zod'

export const CLIENT_API_VERSION = '1.0.0'

/** Sent by the app on every request it makes itself. */
export const CLIENT_API_HEADER = 'x-desktop-api'

const semver = z.string().regex(/^\d+\.\d+\.\d+$/)

/** What the server answers before anyone has signed in. */
export const compatResponseSchema = z.object({ server: semver, minimum: semver })
export type CompatResponse = z.infer<typeof compatResponseSchema>

/**
 * - `current`: carry on
 * - `recommended`: an update exists; say so and carry on
 * - `required`: the app must update before it does anything
 * - `server-behind`: the app's major is newer than the server's; the server has to be deployed
 */
export type CompatVerdict = 'current' | 'recommended' | 'required' | 'server-behind'

const parts = (v: string) => v.split('.').map(Number) as [number, number, number]

/** Negative when `a` is the older version, zero when they are equal. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)]
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

export function compatVerdict(client: string, { server, minimum }: CompatResponse): CompatVerdict {
  const [clientMajor] = parts(client)
  const [serverMajor] = parts(server)
  if (compareVersions(client, minimum) < 0 || clientMajor < serverMajor - 1) return 'required'
  if (clientMajor > serverMajor) return 'server-behind'
  return compareVersions(client, server) < 0 ? 'recommended' : 'current'
}
