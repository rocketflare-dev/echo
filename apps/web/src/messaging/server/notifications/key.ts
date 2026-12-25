/** The server's push key (`WEB_PUSH_PRIVATE_KEY`). Light: sending a message asks only whether it is there. */
import { messagingConfigShape } from '@rocketflare/shared/messaging/index'
import { z } from 'zod'

export interface PushKey {
  jwk: { kty: 'EC'; crv: 'P-256'; d: string; x: string; y: string }
  /** The uncompressed point, base64url: what a browser subscribes with. */
  publicKey: string
}

const bytes = (value: string) =>
  Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))

/** `null`: this server sends no notifications. `loadConfig` has already refused a malformed value. */
export function pushKey(config: object): PushKey | null {
  const value = z.object(messagingConfigShape).parse(config).WEB_PUSH_PRIVATE_KEY
  if (!value) return null
  const { d, x, y } = JSON.parse(new TextDecoder().decode(bytes(value)))
  const point = [4, ...bytes(x), ...bytes(y)]
  const publicKey = btoa(String.fromCharCode(...point))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
  return { jwk: { kty: 'EC', crv: 'P-256', d, x, y }, publicKey }
}
