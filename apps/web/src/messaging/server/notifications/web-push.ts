/**
 * Web push with WebCrypto alone: the payload encrypted for one browser (RFC 8291, `aes128gcm`) and
 * the server naming itself to the push service (VAPID, RFC 8292). Loaded only by the job.
 */
import type { PushKey } from './key'

const RECORD_SIZE = 4096
const TOKEN_SECONDS = 12 * 60 * 60
const TTL_SECONDS = 24 * 60 * 60
const TIMEOUT_MS = 10_000

const text = new TextEncoder()

/** Bytes WebCrypto and `fetch` take: never over shared memory. */
type Bytes = Uint8Array<ArrayBuffer>

export const fromBase64Url = (value: string) =>
  Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))

export const toBase64Url = (value: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(value)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

const join = (...parts: Bytes[]) => {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

async function hkdf(salt: Bytes, secret: Bytes, info: Bytes, length: number) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  const params = { name: 'HKDF', hash: 'SHA-256', salt, info }
  return new Uint8Array(await crypto.subtle.deriveBits(params, key, length * 8))
}

export interface Subscription {
  endpoint: string
  /** base64url, as `PushSubscription.toJSON()` gives them. */
  p256dh: string
  auth: string
}

/** The salt and the server's one-off key: given only by a test, else made for each message. */
export interface Fixed {
  salt?: Bytes
  keys?: CryptoKeyPair
}

const ECDH = { name: 'ECDH', namedCurve: 'P-256' }

/** The request body for one browser: the header, then one encrypted record. */
export async function encryptPush(
  plaintext: Bytes,
  { p256dh, auth }: Pick<Subscription, 'p256dh' | 'auth'>,
  fixed: Fixed = {}
): Promise<Bytes> {
  const salt = fixed.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const keys =
    fixed.keys ?? ((await crypto.subtle.generateKey(ECDH, false, ['deriveBits'])) as CryptoKeyPair)
  const theirs = fromBase64Url(p256dh)
  const theirKey = await crypto.subtle.importKey('raw', theirs, ECDH, false, [])
  const ours = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer)
  // `public` is the standard's name; the Workers types call it `$public`.
  const agree = { name: 'ECDH', public: theirKey } as unknown as Parameters<
    typeof crypto.subtle.deriveBits
  >[0]
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agree, keys.privateKey, 256))

  const ikm = await hkdf(
    fromBase64Url(auth),
    shared,
    join(text.encode('WebPush: info\0'), theirs, ours),
    32
  )
  const key = await crypto.subtle.importKey(
    'raw',
    await hkdf(salt, ikm, text.encode('Content-Encoding: aes128gcm\0'), 16),
    'AES-GCM',
    false,
    ['encrypt']
  )
  const iv = await hkdf(salt, ikm, text.encode('Content-Encoding: nonce\0'), 12)
  // 2: the last record.
  const record = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    join(plaintext, new Uint8Array([2]))
  )
  const size = new Uint8Array(4)
  new DataView(size.buffer).setUint32(0, RECORD_SIZE)
  return join(salt, size, new Uint8Array([ours.length]), ours, new Uint8Array(record))
}

/** The `Authorization` header for one push service: a token signed for its origin alone. */
export async function vapidAuthorization(endpoint: string, key: PushKey, subject: string) {
  const part = (value: object) => toBase64Url(text.encode(JSON.stringify(value)))
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + TOKEN_SECONDS,
    sub: subject,
  })}`
  const signer = await crypto.subtle.importKey(
    'jwk',
    key.jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  )
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signer,
    text.encode(unsigned)
  )
  return `vapid t=${unsigned}.${toBase64Url(signature)}, k=${key.publicKey}`
}

/** Post one notification. Answers the push service's status; throws when it cannot be reached. */
export async function postPush(
  endpoint: string,
  body: Bytes,
  authorization: string
): Promise<number> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(TTL_SECONDS),
      Urgency: 'high',
    },
    body,
    // The address was checked; wherever it points on to was not.
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  await res.body?.cancel()
  return res.status
}
