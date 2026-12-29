/** Asking Cloudflare about a Turnstile token (`@rocketflare/shared/turnstile`, docs/app/community.md). */
import { ApiError } from '@rocketflare/kit-core/http/errors'
import type { PluginConfig, PluginLogger } from '@rocketflare/kit-sdk/types'
import {
  TURNSTILE_ACTION,
  TURNSTILE_FAILED,
  TURNSTILE_ORIGIN,
  TURNSTILE_UNAVAILABLE,
  turnstileConfigShape,
} from '@rocketflare/shared/turnstile/index'
import { z } from 'zod'

const SITEVERIFY_URL = `${TURNSTILE_ORIGIN}/turnstile/v0/siteverify`
const TIMEOUT_MS = 5000

/** Cloudflare's documented test secrets (always passes, always fails, token already used). */
const TEST_SECRET = /^[123]x0{31}AA$/

const answerSchema = z.object({
  success: z.boolean(),
  action: z.string().optional(),
  hostname: z.string().optional(),
  'error-codes': z.array(z.string()).optional(),
})

/** The codes that say the fault is ours or Cloudflare's, so another token would fare no better. */
const NOT_THE_PERSONS = [
  'missing-input-secret',
  'invalid-input-secret',
  'bad-request',
  'internal-error',
]

function keysOf(config: PluginConfig) {
  return z.object(turnstileConfigShape).parse(config)
}

/** The key the page's widget is given; null while Turnstile is off. */
export function turnstileSiteKey(config: PluginConfig): string | null {
  const { TURNSTILE_SITE_KEY: site, TURNSTILE_SECRET_KEY: secret } = keysOf(config)
  return site && secret ? site : null
}

const failed = () =>
  new ApiError(400, 'The check that you are a person did not pass. Try again.', TURNSTILE_FAILED)
const unavailable = () =>
  new ApiError(
    503,
    'The check that you are a person cannot be made just now. Try again.',
    TURNSTILE_UNAVAILABLE
  )

/**
 * Throws unless the token was made for this form on this site. Does nothing while Turnstile is off.
 * Nothing logged here names a key, a token or an address.
 */
export async function assertTurnstile(input: {
  config: PluginConfig
  logger: PluginLogger
  token: string | undefined
  remoteIp: string | undefined
}): Promise<void> {
  const { config, logger, token, remoteIp } = input
  const { TURNSTILE_SITE_KEY: site, TURNSTILE_SECRET_KEY: secret } = keysOf(config)
  if (!site || !secret) {
    // A forgotten half must not take sign-in down, so it is off and said.
    if (site || secret) logger.error('Turnstile is off: only one of its two keys is set')
    return
  }
  if (!token) throw failed()

  let answer: z.infer<typeof answerSchema>
  try {
    const res = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      body: new URLSearchParams({
        secret,
        response: token,
        ...(remoteIp && { remoteip: remoteIp }),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`siteverify answered ${res.status}`)
    answer = answerSchema.parse(await res.json())
  } catch (err) {
    logger.warn({ err }, 'Turnstile could not be asked')
    throw unavailable()
  }

  if (!answer.success) {
    const codes = answer['error-codes'] ?? []
    if (codes.some(code => NOT_THE_PERSONS.includes(code))) {
      logger.error({ codes }, 'Turnstile refused to check a token')
      throw unavailable()
    }
    throw failed()
  }

  // A test secret answers `example.com` and no action, whatever the page: let that pass on a developer's machine alone.
  if (config.APP_ENV === 'development' && TEST_SECRET.test(secret)) return
  if (
    answer.action !== TURNSTILE_ACTION ||
    answer.hostname !== new URL(String(config.APP_URL)).hostname
  )
    throw failed()
}
