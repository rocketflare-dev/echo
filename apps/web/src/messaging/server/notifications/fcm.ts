/**
 * Google's push service for the Android app (FCM, HTTP v1). It is given a phone's token and bytes only
 * that phone can read: never a name, a channel or a word. Loaded only by the job.
 */
import { type FcmAccount, PHONE_PUSH_FIELD } from '@rocketflare/shared/android-push/index'
import { toBase64Url } from './web-push'

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const TOKEN_SECONDS = 10 * 60
const TTL_SECONDS = 24 * 60 * 60
const TIMEOUT_MS = 10_000

const text = new TextEncoder()

/** The account's key, a PKCS #8 PEM, as WebCrypto takes it. */
const pkcs8 = (pem: string) =>
  Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0))

export type FcmAccess = { token: string } | { status: number }

/** Prove who we are to Google: one token serves a whole job. Throws when Google cannot be reached. */
export async function fcmAccess(account: FcmAccount): Promise<FcmAccess> {
  const part = (value: object) => toBase64Url(text.encode(JSON.stringify(value)))
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: account.client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + TOKEN_SECONDS,
  })}`
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
  const signer = await crypto.subtle.importKey(
    'pkcs8',
    pkcs8(account.private_key),
    algorithm,
    false,
    ['sign']
  )
  const signature = await crypto.subtle.sign(algorithm, signer, text.encode(unsigned))
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${toBase64Url(signature)}`,
    }).toString(),
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) {
    await res.body?.cancel()
    return { status: res.status }
  }
  const { access_token: token } = (await res.json()) as { access_token?: unknown }
  return typeof token === 'string' ? { token } : { status: 502 }
}

/**
 * Post one notification to one phone. Answers Google's status, 404 for a phone that no longer has the
 * app; throws when Google cannot be reached. There is no `notification` in it, which Google would read
 * and Android would show without asking the app: the app reads the bytes and shows it.
 */
export async function postToPhone(
  account: FcmAccount,
  access: string,
  phone: string,
  encrypted: Uint8Array
): Promise<number> {
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          token: phone,
          data: { [PHONE_PUSH_FIELD]: toBase64Url(encrypted) },
          android: { priority: 'HIGH', ttl: `${TTL_SECONDS}s` },
        },
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }
  )
  await res.body?.cancel()
  return res.status
}
