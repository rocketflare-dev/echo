/**
 * Notifications in the phone apps: contracts. An iPhone's own part is `../apple-push/index.ts`. Served under `/api/messaging`, all of it the caller's own:
 *
 *   GET    /notifications/phones         → `phonePushSchema`
 *   POST   /notifications/phones         `registerPhoneSchema` → 204, new or already there
 *   POST   /notifications/phones/remove  `removePhoneSchema` → 204, there or not
 *   POST   /notifications/phones/test    `testPhoneSchema` → 202; 404 for a phone that is not the caller's
 *
 * Who is notified, and of what, is `../notifications/index.ts`: a phone is one more device there.
 *
 * Google passes a notification on and cannot read it. The phone makes a key pair of its own, the server
 * encrypts for that phone alone (RFC 8291, as for a browser), and Google sees the phone's token, a size
 * and a time.
 */
import { z } from 'zod'
import { APPLE_TOKEN } from '../apple-push/index'
import { registerDeviceSchema } from '../notifications/index'

/** What Google knows the phone's copy of the app by. Never an address: it cannot pass for a browser's. */
const phoneTokenSchema = z.string().regex(/^[\w:-]{32,1024}$/, 'Not a phone’s push token')

export const phonePushSchema = z.object({
  /** Whether this server can send to Android phones at all. */
  enabled: z.boolean(),
  /** And to iPhones. A server from before them does not say. */
  ios: z.boolean().optional(),
})
export type PhonePush = z.infer<typeof phonePushSchema>

export const registerPhoneSchema = z
  .object({
    token: phoneTokenSchema,
    keys: registerDeviceSchema.shape.keys,
    /** Left out by an Android phone. */
    kind: z.enum(['ios']).optional(),
  })
  .refine(({ kind, token }) => kind !== 'ios' || APPLE_TOKEN.test(token), 'Not an iPhone’s token')
export type RegisterPhone = z.infer<typeof registerPhoneSchema>
export const removePhoneSchema = z.object({ token: phoneTokenSchema })
export type RemovePhone = z.infer<typeof removePhoneSchema>
export const testPhoneSchema = removePhoneSchema.extend({ nonce: z.uuid() })
export type TestPhone = z.infer<typeof testPhoneSchema>

/** The one field of the message Google passes on: the encrypted `pushPayloadSchema`, base64url. */
export const PHONE_PUSH_FIELD = 'e'

const serviceAccountSchema = z.object({
  project_id: z.string().regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/),
  client_email: z.email(),
  private_key: z.string().startsWith('-----BEGIN PRIVATE KEY-----'),
})
export type FcmAccount = z.infer<typeof serviceAccountSchema>

/** The service account's JSON file, base64-encoded: what `FCM_SERVICE_ACCOUNT` holds. `null`: malformed. */
export function readFcmAccount(value: string): FcmAccount | null {
  try {
    const json = JSON.parse(atob(value.trim().replaceAll('-', '+').replaceAll('_', '/')))
    return serviceAccountSchema.safeParse(json).data ?? null
  } catch {
    return null
  }
}

export const androidPushConfigShape = {
  // A blank `KEY=` line is unset. The message is fixed, so a bad value is never printed.
  FCM_SERVICE_ACCOUNT: z.preprocess(
    value => (value === '' ? undefined : value),
    z
      .string()
      .refine(value => readFcmAccount(value) !== null, 'Not a service account’s JSON key in base64')
      .optional()
  ),
}
