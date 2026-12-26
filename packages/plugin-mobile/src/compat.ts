/** What the compat route answers. Every bad setting falls back: a typo must not lock phones out. */
import type { PluginConfig, PluginLogger } from '@rocketflare/kit-sdk/types'
import {
  CLIENT_API_VERSION,
  type CompatResponse,
  compareVersions,
  isVersion,
  type Versions,
} from './contracts/client-api'
import type { AppIdentity } from './contracts/sign-in'

/** The start of the previous major: the oldest version a server ever answers. */
export function oldestAnswered(server: string): string {
  return `${Math.max(0, Number(server.split('.')[0]) - 1)}.0.0`
}

export interface Compat {
  response: Versions
  /** Why the setting was not used. */
  problem?: string
}

export function compatFor(
  setting: string | undefined,
  server: string = CLIENT_API_VERSION,
  variable = 'MOBILE_MIN_CLIENT_VERSION'
): Compat {
  const oldest = oldestAnswered(server)
  const wanted = setting?.trim()
  const fallback = (why: string): Compat => ({
    response: { server, minimum: oldest },
    problem: `${variable} ${why}; using ${oldest}`,
  })
  if (!wanted) return { response: { server, minimum: oldest } }
  if (!isVersion(wanted)) return fallback('is not a version like 1.2.0')
  if (compareVersions(wanted, server) > 0) return fallback(`is above this server's own ${server}`)
  if (compareVersions(wanted, oldest) < 0) return fallback('is older than any version answered')
  return { response: { server, minimum: wanted } }
}

/** The last answer: a bad setting is then logged once for each isolate, not for each phone. */
let last: { from: string; response: CompatResponse } | undefined

/** `identity`: the app's own, for the version of its own routes. Without its `api` nothing is said of them. */
export function compatResponse(
  config: PluginConfig,
  logger: PluginLogger,
  identity?: Pick<AppIdentity, 'api'>
): CompatResponse {
  const { MOBILE_MIN_CLIENT_VERSION: client, MOBILE_MIN_APP_API_VERSION: app } = config as {
    MOBILE_MIN_CLIENT_VERSION?: string
    MOBILE_MIN_APP_API_VERSION?: string
  }
  const own = identity?.api
  const from = JSON.stringify([client, app, own])
  if (last?.from === from) return last.response
  const forClient = compatFor(client)
  const forApp =
    own !== undefined && isVersion(own)
      ? compatFor(app, own, 'MOBILE_MIN_APP_API_VERSION')
      : undefined
  const problems = [
    forClient.problem,
    forApp?.problem,
    own !== undefined && !forApp && '`api` in identity.ts is not a version like 1.2.0; left out',
  ]
  for (const problem of problems)
    if (problem) logger.error({ client, app, own }, `mobile: ${problem}`)
  const response = { ...forClient.response, ...(forApp && { app: forApp.response }) }
  last = { from, response }
  return response
}
