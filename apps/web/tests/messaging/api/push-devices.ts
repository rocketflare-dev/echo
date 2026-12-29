/** A browser or phone as a test plays it: its own keys, and what it reads with them. */
import { expect } from 'vitest'
import { fromBase64Url, toBase64Url } from '@/messaging/server/notifications/web-push'

const utf8 = new TextEncoder()
export const ECDH = { name: 'ECDH', namedCurve: 'P-256' }

export interface Browser {
  endpoint: string
  keys: { p256dh: string; auth: string }
  pair: CryptoKeyPair
}

export async function browser(
  endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`
) {
  const pair = (await crypto.subtle.generateKey(ECDH, false, ['deriveBits'])) as CryptoKeyPair
  const point = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer
  const auth = crypto.getRandomValues(new Uint8Array(16))
  const keys = { p256dh: toBase64Url(point), auth: toBase64Url(auth) }
  return { endpoint, keys, pair } satisfies Browser
}

type Bytes = Uint8Array<ArrayBuffer>
const hkdf = async (salt: Bytes, ikm: Bytes, info: Bytes, length: number) => {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const params = { name: 'HKDF', hash: 'SHA-256', salt, info }
  return new Uint8Array(await crypto.subtle.deriveBits(params, key, length * 8))
}

/** RFC 8291 from the browser's side. */
export async function decrypt(body: Uint8Array, { keys, pair }: Browser) {
  const salt = body.slice(0, 16)
  const idLength = body[20] ?? 0
  const server = body.slice(21, 21 + idLength)
  const serverKey = await crypto.subtle.importKey('raw', server, ECDH, false, [])
  const agree = { name: 'ECDH', public: serverKey } as never
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agree, pair.privateKey, 256))
  const info = Buffer.concat([utf8.encode('WebPush: info\0'), fromBase64Url(keys.p256dh), server])
  const ikm = await hkdf(fromBase64Url(keys.auth), shared, new Uint8Array(info), 32)
  const cek = await hkdf(salt, ikm, utf8.encode('Content-Encoding: aes128gcm\0'), 16)
  const iv = await hkdf(salt, ikm, utf8.encode('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const record = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body.slice(21 + idLength))
  )
  expect(record.at(-1)).toBe(2)
  return new TextDecoder().decode(record.slice(0, -1))
}
