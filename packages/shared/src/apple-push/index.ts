/**
 * Notifications in the iPhone app: what the server needs to ask Apple to pass one on. The routes are the Android
 * app's (`../android-push/index.ts`), where an iPhone signs up with `kind: 'ios'`.
 *
 * Apple is given the phone's token, the fixed words "New message" and bytes only that phone can read. A small
 * extension in the app opens them and puts the real words in, before iOS shows the notification.
 */
import { z } from 'zod'

/** What Apple knows the phone's copy of the app by: bytes, in hex. */
export const APPLE_TOKEN = /^[0-9a-f]{64,200}$/

const appleKeySchema = z.object({
  keyId: z.string().regex(/^[A-Z0-9]{10}$/),
  teamId: z.string().regex(/^[A-Z0-9]{10}$/),
  /** The app's bundle id, which Apple calls the topic. */
  topic: z.string().regex(/^[A-Za-z0-9.-]{3,155}$/),
  /** The `.p8` file as it came. */
  privateKey: z.string().startsWith('-----BEGIN PRIVATE KEY-----'),
})
export type AppleKey = z.infer<typeof appleKeySchema>

/** What `APNS_KEY` holds: that, as JSON in base64. `apps/mobile/scripts/apple-key.ts` writes it. `null`: malformed. */
export function readAppleKey(value: string): AppleKey | null {
  try {
    const json = JSON.parse(atob(value.trim().replaceAll('-', '+').replaceAll('_', '/')))
    return appleKeySchema.safeParse(json).data ?? null
  } catch {
    return null
  }
}

export const applePushConfigShape = {
  // A blank `KEY=` line is unset. The message is fixed, so a bad value is never printed.
  APNS_KEY: z.preprocess(
    value => (value === '' ? undefined : value),
    z
      .string()
      .refine(
        value => readAppleKey(value) !== null,
        'Not what apps/mobile/scripts/apple-key.ts writes'
      )
      .optional()
  ),
}
