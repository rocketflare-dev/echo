/**
 * What the server sends notifications with: `WEB_PUSH_PRIVATE_KEY` to browsers, `FCM_SERVICE_ACCOUNT` to
 * Android phones, `APNS_KEY` to iPhones. Light: sending a message asks only whether one is there.
 */
import { type FcmAccount, readFcmAccount } from '@rocketflare/shared/android-push/index'
import { type AppleKey, readAppleKey } from '@rocketflare/shared/apple-push/index'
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

/** `null`: this server sends nothing to iPhones. */
export function appleKey(config: object): AppleKey | null {
  const value = z.object(messagingConfigShape).parse(config).APNS_KEY
  return value ? readAppleKey(value) : null
}

/** `null`: this server sends nothing to Android phones. */
export function fcmAccount(config: object): FcmAccount | null {
  const value = z.object(messagingConfigShape).parse(config).FCM_SERVICE_ACCOUNT
  return value ? readFcmAccount(value) : null
}

/** Whether anything at all can be sent. */
export const sendsNotifications = (config: object) =>
  pushKey(config) !== null || fcmAccount(config) !== null || appleKey(config) !== null
