/** What the compat route answers. Every bad setting falls back: a typo must not lock people out. */
import type { PluginConfig, PluginLogger } from '@rocketflare/kit-sdk/types'
import {
  CLIENT_API_VERSION,
  type CompatResponse,
  compareVersions,
  compatResponseSchema,
} from './contracts/client-api'

/** The start of the previous major: the oldest version a server ever answers. */
export function oldestAnswered(server: string): string {
  return `${Math.max(0, Number(server.split('.')[0]) - 1)}.0.0`
}

export interface Compat {
  response: CompatResponse
  /** Why the setting was not used. */
  problem?: string
}

export function compatFor(
  setting: string | undefined,
  server: string = CLIENT_API_VERSION
): Compat {
  const oldest = oldestAnswered(server)
  const wanted = setting?.trim()
  const fallback = (why: string): Compat => ({
    response: { server, minimum: oldest },
    problem: `DESKTOP_MIN_CLIENT_VERSION ${why}; using ${oldest}`,
  })
  if (!wanted) return { response: { server, minimum: oldest } }
  if (!compatResponseSchema.shape.minimum.safeParse(wanted).success) {
    return fallback('is not a version like 1.2.0')
  }
  if (compareVersions(wanted, server) > 0) return fallback(`is above this server's own ${server}`)
  if (compareVersions(wanted, oldest) < 0) return fallback('is older than any version answered')
  return { response: { server, minimum: wanted } }
}

/** The last answer: a bad setting is then logged once for each isolate, not for each app. */
let last: { setting: string | undefined; response: CompatResponse } | undefined

export function compatResponse(config: PluginConfig, logger: PluginLogger): CompatResponse {
  const { DESKTOP_MIN_CLIENT_VERSION: setting } = config as { DESKTOP_MIN_CLIENT_VERSION?: string }
  if (last && last.setting === setting) return last.response
  const { response, problem } = compatFor(setting)
  if (problem) logger.error({ setting }, `desktop: ${problem}`)
  last = { setting, response }
  return response
}
