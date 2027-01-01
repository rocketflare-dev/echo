/**
 * Apple's push service for the iPhone app (APNs). It is given a phone's token, the words "New message" and
 * bytes only that phone can read: never a name, a channel or a word. Loaded only by the job.
 *
 * Apple speaks HTTP/2 alone. A deployed Worker's `fetch` does too; one run on this machine cannot reach it.
 */
import { PHONE_PUSH_FIELD } from '@rocketflare/shared/android-push/index'
import type { AppleKey } from '@rocketflare/shared/apple-push/index'
import { toBase64Url } from './web-push'

const HOST = 'https://api.push.apple.com'
/** Apple refuses a token over an hour old, and a new one more often than every 20 minutes. */
const TOKEN_SECONDS = 40 * 60
const TTL_SECONDS = 24 * 60 * 60
const TIMEOUT_MS = 10_000

const text = new TextEncoder()
const now = () => Math.floor(Date.now() / 1000)

/** The last one made here. Another copy of the Worker makes its own, of the same age. */
let last: { of: string; token: Promise<string> } | undefined

/** Prove who we are to Apple. */
export function appleToken(key: AppleKey): Promise<string> {
  const issued = Math.floor(now() / TOKEN_SECONDS) * TOKEN_SECONDS
  const of = `${key.keyId}.${issued}.${key.privateKey}`
  if (last?.of !== of) last = { of, token: sign(key, issued) }
  return last.token
}

async function sign({ keyId, teamId, privateKey }: AppleKey, issued: number) {
  const part = (value: object) => toBase64Url(text.encode(JSON.stringify(value)))
  const unsigned = `${part({ alg: 'ES256', kid: keyId })}.${part({ iss: teamId, iat: issued })}`
  const der = Uint8Array.from(atob(privateKey.replace(/-----[^-]+-----|\s/g, '')), c =>
    c.charCodeAt(0)
  )
  const algorithm = { name: 'ECDSA', namedCurve: 'P-256' }
  const signer = await crypto.subtle.importKey('pkcs8', der, algorithm, false, ['sign'])
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signer,
    text.encode(unsigned)
  )
  return `${unsigned}.${toBase64Url(signature)}`
}

/** Apple's words for a phone that no longer has this app. They come with a 400, as our own mistakes do. */
const GONE = new Set(['BadDeviceToken', 'DeviceTokenNotForTopic', 'Unregistered'])

/**
 * Post one notification to one phone. Answers Apple's status, 410 for a phone that no longer has the app;
 * throws when Apple cannot be reached. The app's extension reads the bytes and puts the words in
 * (`mutable-content`). Where it cannot, these are what is shown.
 */
export async function postToApple(
  { topic }: AppleKey,
  signed: string,
  phone: string,
  encrypted: Uint8Array
): Promise<number> {
  const res = await fetch(`${HOST}/3/device/${phone}`, {
    method: 'POST',
    headers: {
      Authorization: `bearer ${signed}`,
      'apns-topic': topic,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-expiration': String(now() + TTL_SECONDS),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      aps: {
        alert: { title: 'Echo', body: 'New message' },
        sound: 'default',
        'mutable-content': 1,
      },
      [PHONE_PUSH_FIELD]: toBase64Url(encrypted),
    }),
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (res.status !== 400) {
    await res.body?.cancel()
    return res.status
  }
  const said = (await res.json().catch(() => null)) as { reason?: unknown } | null
  return typeof said?.reason === 'string' && GONE.has(said.reason) ? 410 : 400
}
