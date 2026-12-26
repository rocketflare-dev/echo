/**
 * The client API version: what a phone app and the server agree on. It covers the bridge and every
 * route a native screen calls, and it is the plugin's own number, not the kit's.
 *
 * Server first: a server answers the current major and the one before it. `minimum` is raised by a
 * person once the new app is live (or at once for a security problem), never by a deploy.
 */
import { z } from 'zod'

export const CLIENT_API_VERSION = '1.1.0'

/** Sent by the app on every request it makes itself. */
export const CLIENT_API_HEADER = 'x-mobile-api'

const semver = z.string().regex(/^\d+\.\d+\.\d+$/)

const versionsSchema = z.object({ server: semver, minimum: semver })
export type Versions = z.infer<typeof versionsSchema>

/** What the server answers before anyone has signed in. */
export const compatResponseSchema = versionsSchema.extend({
  /** The same two for the app's own routes and live events (`AppIdentity.api`). An older server leaves it out. */
  app: versionsSchema.optional(),
})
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

export function compatVerdict(client: string, { server, minimum }: Versions): CompatVerdict {
  const [clientMajor] = parts(client)
  const [serverMajor] = parts(server)
  if (compareVersions(client, minimum) < 0 || clientMajor < serverMajor - 1) return 'required'
  if (clientMajor > serverMajor) return 'server-behind'
  return compareVersions(client, server) < 0 ? 'recommended' : 'current'
}

const BY_SEVERITY: readonly CompatVerdict[] = [
  'current',
  'recommended',
  'server-behind',
  'required',
]

/** The stricter verdict of the two an app has: the plugin's client API, and its own where it has one. */
export function appVerdict(answer: CompatResponse, ownApi?: string): CompatVerdict {
  const verdict = compatVerdict(CLIENT_API_VERSION, answer)
  if (!ownApi || !answer.app) return verdict
  const own = compatVerdict(ownApi, answer.app)
  return BY_SEVERITY.indexOf(own) > BY_SEVERITY.indexOf(verdict) ? own : verdict
}

export const isVersion = (value: string): boolean => semver.safeParse(value).success
