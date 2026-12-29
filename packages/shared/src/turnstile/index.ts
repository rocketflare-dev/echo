/**
 * Cloudflare Turnstile on the forms that email a sign-in link: the sign-in page and a community channel's page
 * (`../joining-page`). Docs: docs/app/community.md.
 *
 * - `TURNSTILE_SITE_KEY` is a var and public; `TURNSTILE_SECRET_KEY` is a secret. It is on only with both. With
 *   neither it is off, as on a developer's machine; with one alone it is off too, and each request for a link logs an error
 * - `GET /auth/methods` answers the site key as `turnstileSiteKey`, only when it is on
 * - `POST /auth/magic-link/request` takes the widget's answer as `turnstileToken`. While it is on, a request
 *   without a good one sends nothing: 400 `turnstile_failed`, or 503 `turnstile_unavailable` when Cloudflare
 *   cannot be asked. Neither says anything about the address
 * - A token works once and for five minutes, so the page asks for another after each try
 */
import { z } from 'zod'

const blankAsUnset = z.preprocess(
  value => (value === '' ? undefined : value),
  z.string().trim().min(1).optional()
)

export const turnstileConfigShape = {
  TURNSTILE_SITE_KEY: blankAsUnset,
  TURNSTILE_SECRET_KEY: blankAsUnset,
}

/** What the widget is told it guards, and what Cloudflare must say the token was made for. */
export const TURNSTILE_ACTION = 'sign-in-link'
export const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com'

export const TURNSTILE_FAILED = 'turnstile_failed'
export const TURNSTILE_UNAVAILABLE = 'turnstile_unavailable'

/** Cloudflare's own limit on a token's length. */
export const turnstileTokenSchema = z.string().min(1).max(2048)
