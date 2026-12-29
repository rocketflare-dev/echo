/**
 * Browser notifications: contracts. Served under `/api/messaging`, all of it the caller's own:
 *
 *   GET    /notifications/settings      → `notificationSettingsSchema`
 *   PUT    /notifications/settings      `updateNotificationSettingsSchema` → `notificationSettingsSchema`
 *   PUT    /channels/:id/notify         `setChannelNotifySchema` → `channelSchema`; 403 `not_in_channel`
 *   POST   /notifications/devices       `registerDeviceSchema` → 204, new or already there
 *   POST   /notifications/devices/remove  `removeDeviceSchema` → 204, there or not
 *   POST   /notifications/test          `testDeviceSchema` → 202; 404 for a browser that is not the caller's
 *   GET    /notifications/recent        `recentNotificationsQuerySchema` → `recentNotificationsSchema`
 *
 * What notifies a person, their own messages never:
 * - every message of a direct message, replies in its threads included, unless they muted it
 * - a mention, by name or by `@channel`, in a channel or a thread, unless they muted the channel
 * - with `all`, each message in the channel itself. A reply notifies only whom it mentions
 *
 * A few seconds after sending, a job asks the database again: still in the channel, not deleted, not
 * read yet on any device, and not in quiet hours. What quiet hours hold back is never sent later.
 * An edit notifies nobody.
 */
import { z } from 'zod'

/** `all` and `mentions` are the same in a direct message, where every message notifies. */
export const notifyLevelSchema = z.enum(['all', 'mentions', 'muted'])
export type NotifyLevel = z.infer<typeof notifyLevelSchema>
export const setChannelNotifySchema = z.object({ level: notifyLevelSchema })
export type SetChannelNotify = z.infer<typeof setChannelNotifySchema>

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 18:30')

/** Every day from `start` up to `end` in the person's own time zone; past midnight when `end` is earlier. */
export const quietHoursSchema = z
  .object({
    start: timeOfDay,
    end: timeOfDay,
    timeZone: z.string().max(64).refine(isTimeZone, 'Unknown time zone'),
  })
  .refine(hours => hours.start !== hours.end, {
    path: ['end'],
    message: 'Quiet hours need to end at a different time than they start',
  })
export type QuietHours = z.infer<typeof quietHoursSchema>

export const updateNotificationSettingsSchema = z.object({
  /** `null`: none. */
  quietHours: quietHoursSchema.nullable(),
})
export type UpdateNotificationSettings = z.infer<typeof updateNotificationSettingsSchema>
export const notificationSettingsSchema = updateNotificationSettingsSchema.extend({
  /** What a browser subscribes with; `null` when this server has no key, so nothing can be sent. */
  publicKey: z.string().nullable(),
})
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>

/** The browsers' own push services. The server posts to this address, so no other is taken. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
]
export const isPushEndpoint = (value: string) => {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return (
    url.protocol === 'https:' &&
    !url.port &&
    !url.username &&
    !url.password &&
    PUSH_HOSTS.some(host => host.test(url.hostname))
  )
}
const endpointSchema = z.string().max(2000).refine(isPushEndpoint, 'Not a browser push address')

/** What `PushSubscription.toJSON()` gives. `keys` are base64url. */
export const registerDeviceSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({
    /** An uncompressed P-256 point: 65 bytes. */
    p256dh: z.string().regex(/^[\w-]{87}$/),
    /** 16 bytes. */
    auth: z.string().regex(/^[\w-]{22}$/),
  }),
})
export type RegisterDevice = z.infer<typeof registerDeviceSchema>
export const removeDeviceSchema = z.object({ endpoint: endpointSchema })
export type RemoveDevice = z.infer<typeof removeDeviceSchema>

/** Sends one notification to the caller's own browser. The page knows its arrival by `testTag(nonce)`. */
export const testDeviceSchema = removeDeviceSchema.extend({ nonce: z.uuid() })
export type TestDevice = z.infer<typeof testDeviceSchema>
export const testTag = (nonce: string) => `test:${nonce}`

/** What the service worker receives, encrypted for that one browser. */
export const pushPayloadSchema = z.object({
  /** "Sam in #general", or "Sam" for a direct message. */
  title: z.string(),
  /** The start of the text, mentions as names; "Sent a file: plan.pdf" for files alone. */
  body: z.string(),
  /** The message's id: the same message shown twice replaces itself. */
  tag: z.string(),
  /** A path of this app that opens the message in its own workspace (`openMessagePath`). */
  url: z.string(),
  /** When it was sent, in milliseconds: several sent at once may arrive in another order. */
  at: z.number().int().optional(),
})
export type PushPayload = z.infer<typeof pushPayloadSchema>

/** The desktop app asks this itself, for the channels that have just changed. */
export const RECENT_CHANNELS_MAX = 20
export const recentNotificationsQuerySchema = z.object({
  /** Channel ids, joined by commas. One the caller is not in is passed over. */
  channels: z
    .string()
    .transform(value => value.split(','))
    .pipe(z.array(z.uuid()).min(1).max(RECENT_CHANNELS_MAX)),
})
export type RecentNotificationsQuery = z.infer<typeof recentNotificationsQuerySchema>
/** What would notify the caller of the last minute's messages there, oldest first. */
export const recentNotificationsSchema = z.object({ items: z.array(pushPayloadSchema) })
export type RecentNotifications = z.infer<typeof recentNotificationsSchema>

/** `/open/<workspace>?to=<path>`: switches to the workspace first, when another is selected. */
export const openMessagePath = (tenantId: string, to: string) =>
  `/open/${tenantId}?to=${encodeURIComponent(to)}`
