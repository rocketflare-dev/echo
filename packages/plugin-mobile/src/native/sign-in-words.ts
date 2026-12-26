/** Why the server did not sign the app in, for the person holding the phone. */
import { ApiError, messageOf } from './errors'

const OTHER_ACCOUNT =
  'This account cannot sign in to the app. Try again and choose “Use a different account”.'

/** By the codes of `redeemNativeSignInRoute`. */
export const SIGN_IN_REFUSALS: Readonly<Record<string, string>> = {
  invalid_code: 'That sign-in took too long, or was already used. Sign in again.',
  sso_required: 'Your organisation requires single sign-on. Sign in again and use it.',
  sign_in_again: 'You signed in to your browser a while ago. Sign in there again.',
  blocked: OTHER_ACCOUNT,
  email_domain_not_allowed: OTHER_ACCOUNT,
  no_tenant: OTHER_ACCOUNT,
  role_confined: OTHER_ACCOUNT,
  acting_session:
    'Your browser is visiting this organisation as support. Leave it there first, or use a different account.',
  tenant_suspended: 'This organisation is suspended.',
  domain_unavailable: 'The app is turned off for your organisation.',
  not_found: 'This server does not let the app sign anyone in. Tell whoever runs it.',
  rate_limited: 'Too many tries. Wait a minute, then sign in again.',
}

export function signInProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return messageOf(error)
  return (
    SIGN_IN_REFUSALS[error.code ?? ''] ?? 'The server could not sign you in. Try again in a moment.'
  )
}
