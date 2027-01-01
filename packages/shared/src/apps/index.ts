/**
 * Apps that post into a workspace (docs/app/apps.md): contracts. An app has a name, a picture, one key and the
 * channels it may post to. It is not a person: it has no address, role or profile, and it reads nothing.
 *
 * For people, under `/api/messaging`:
 *
 *   GET    /apps                               every app → `appListSchema`. Owners and admins: else 403
 *   GET    /channels/:id/apps                  the apps of one channel → `channelAppsSchema`. Any member who reads it
 *   POST   /apps                               `createAppSchema` → 201 `appKeySchema`
 *                                              With `newChannel` the app and its channel are made together, or neither is
 *   PATCH  /apps/:id                           `updateAppSchema` → `appSchema`
 *   POST   /apps/:id/key                       `newKeySchema` → `appKeySchema`
 *   PUT    /apps/:id/channels/:channelId       → `appSchema`
 *   DELETE /apps/:id/channels/:channelId       → 204
 *   DELETE /apps/:id                           revoked → 204. Its messages keep its name and picture
 *   GET    /apps/:id/picture                   its bytes, to whoever is in the workspace
 *
 * For the app, signed out, under `/api/hooks/messaging/apps`, with `Authorization: Bearer <key>`:
 *
 *   GET    /v1/me                              → `appMeSchema`
 *   POST   /v1/messages                        `postSchema` → 201 `postedSchema`; 200 when it changed one
 *   DELETE /v1/messages/:key?channel=          → 204, also when there is none
 *   POST   /slack?key=<key>                    what Slack's incoming webhooks take → `ok`
 *   POST   /github?key=<key>, /linear?key=<key>  that service's own webhooks (`./services`) → 200, also for an event that is
 *                                              not posted. Any key not accepted, or of an app for something else: 404
 *
 * Who may add an app to a channel (`canAddApps`):
 * - a public channel: owners and admins
 * - a private one they are in: owners and admins, and whoever manages it (`canEdit` in `../channel-settings`)
 * - a community channel they read: owners and admins, and whoever made it. Never a direct message, never a guest
 *
 * A channel made with the app (`newChannel`) asks for both rights: to make a channel, and to add an app to one like it
 * that the caller is in. So a public one is for owners and admins. 409 `channel_name_taken` as in `../channels`
 *
 * Who may change an app:
 * - `canEdit` (name, picture, key, whether it may notify): whoever may add apps in every one of its channels. A key
 *   writes to all of them, so nobody is handed one for a channel they are not in
 * - adding it to another channel: `canEdit`, and whoever may add apps in that channel
 * - taking it out of a channel, and deleting what it posted there: whoever may add apps in that channel
 * - `canRevoke`: owners and admins always, and whoever has `canEdit`
 * - Of a private channel the caller is not in, they are told that it is there and whom to ask, never its name
 *
 * What an app sends:
 * - `key` is the app's own name for a message in that channel. Sent again it changes that message, quietly: nothing
 *   turns unread and nobody is told
 * - A card marked `waiting` needs a `key`, or nothing could settle it
 * - It never asks Echo. `<@channel>` is only words. `<@ann@example.com>` mentions that person if they are in the channel
 * - `urgent` counts as a mention of everyone there, if the app `mayNotify`, for `APP_URGENT_AN_HOUR` new messages; past
 *   that it is an ordinary message. Muting and quiet hours still hold
 */
import { z } from 'zod'
import { newCardSchema } from '../cards/index'
import { channelKindSchema, newChannelSchema } from '../channels/index'
import { MESSAGE_BODY_MAX } from '../messages/index'
import { appServiceSchema, areEventsOf } from './services'

export const APPS_ADMINS_ONLY = 'apps_admins_only'
export const APP_CHANNEL_NOT_YOURS = 'app_channel_not_yours'
export const APP_NOT_YOURS = 'app_not_yours'
export const APPS_FULL = 'apps_full'
/** To the app itself. */
export const APP_KEY_REFUSED = 'app_key_refused'
export const APP_CHANNEL_NEEDED = 'channel_needed'
export const APP_CHANNEL_REFUSED = 'channel_refused'
export const APP_THREAD_MISSING = 'thread_missing'

/** In one workspace, revoked ones aside. */
export const APPS_MAX = 100
export const APP_CHANNELS_MAX = 20
export const APP_NAME_MAX = 60
/** The browser makes the picture a square no bigger than this, each way. */
export const APP_PICTURE_PIXELS = 128
export const APP_PICTURE_MAX_BYTES = 128 * 1024
export const APP_PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

export const APP_POSTS_A_MINUTE = 60
export const APP_URGENT_AN_HOUR = 6
/** How long a replaced key goes on working, when asked. */
export const APP_OLD_KEY_HOURS = 24

/** The query-key root, and the entity nudged when an app is added or changed. The nudge names nothing. */
export const MESSAGING_APPS_ENTITY = 'messaging:apps'

/** So that a key found somewhere can be told for what it is. */
export const APP_KEY_PREFIX = 'echoapp_'
export const appKeyPattern = /^echoapp_[A-Za-z0-9_-]{43}$/

/** Echo's own name is its own. */
export const appNameSchema = z
  .string()
  .trim()
  .min(1, 'Give it a name')
  .max(APP_NAME_MAX, `Use at most ${APP_NAME_MAX} characters`)
  .regex(
    /^[^\p{Cc}\p{Zl}\p{Zp}\u200b-\u200f\u202a-\u202e\u2060-\u2069]+$/u,
    'Use ordinary characters'
  )
  .refine(name => name.normalize('NFKC').toLowerCase() !== 'echo', 'Echo has this name')

const who = z.object({ id: z.uuid(), name: z.string().nullable() })

export const appSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  pictureUrl: z.string().nullable(),
  mayNotify: z.boolean(),
  /** The service it is ready-made for, and what of it is posted (`./services`). Null, and none, for any other app. */
  service: appServiceSchema.nullable(),
  events: z.array(z.string()),
  /** Null once their account is gone. */
  addedBy: who.nullable(),
  createdAt: z.coerce.date(),
  /** To the minute. */
  lastPostedAt: z.coerce.date().nullable(),
  /** The key's last four characters. */
  keyHint: z.string(),
  /** The key before this one works until then. */
  oldKeyUntil: z.coerce.date().nullable(),
  /** The channels the caller may read. */
  channels: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      kind: channelKindSchema,
      /** The caller may take the app out of it. */
      canRemove: z.boolean(),
    })
  ),
  /** One for each private channel the caller is not in: whom to ask about it, if anybody is left. */
  elsewhere: z.array(z.object({ contact: who.nullable() })),
  canEdit: z.boolean(),
  canRevoke: z.boolean(),
})
export type App = z.infer<typeof appSchema>

export const appListSchema = z.object({ items: z.array(appSchema) })
export type AppList = z.infer<typeof appListSchema>

export const channelAppsSchema = z.object({
  items: z.array(appSchema),
  canAdd: z.boolean(),
  /** People from outside the workspace read this channel, and so what an app posts there. */
  outsidersRead: z.boolean(),
})
export type ChannelApps = z.infer<typeof channelAppsSchema>

const picture = z.base64().max(Math.ceil(APP_PICTURE_MAX_BYTES / 3) * 4)

const events = z
  .array(z.string().max(40))
  .min(1, 'Choose at least one')
  .max(20)
  .refine(ids => new Set(ids).size === ids.length, 'Each once')

export const createAppSchema = z
  .object({
    name: appNameSchema,
    picture: picture.optional(),
    channelIds: z
      .array(z.uuid())
      .max(APP_CHANNELS_MAX)
      .refine(ids => new Set(ids).size === ids.length, 'Each channel once')
      .default([]),
    /** Made with the app, which posts to it too. The caller is in it. */
    newChannel: newChannelSchema.optional(),
    mayNotify: z.boolean().default(false),
    service: appServiceSchema.optional(),
    /** Left out: those ticked at first. */
    events: events.optional(),
  })
  .refine(app => app.newChannel || app.channelIds.length > 0, {
    path: ['channelIds'],
    message: 'Choose a channel',
  })
  .refine(app => !app.newChannel || app.channelIds.length < APP_CHANNELS_MAX, {
    path: ['channelIds'],
    message: `An app posts to at most ${APP_CHANNELS_MAX} channels`,
  })
  .refine(app => !app.events || (app.service && areEventsOf(app.service, app.events)), {
    path: ['events'],
    message: 'Choose from the events of that service',
  })
export type CreateApp = z.input<typeof createAppSchema>

/** What is left out stays as it is. */
export const updateAppSchema = z
  .object({
    name: appNameSchema.optional(),
    /** `null` takes it away. */
    picture: picture.nullable().optional(),
    mayNotify: z.boolean().optional(),
    /** Of its own service: else 400. */
    events: events.optional(),
  })
  .refine(change => Object.values(change).some(value => value !== undefined), 'Nothing to change')
export type UpdateApp = z.input<typeof updateAppSchema>

/** `keepOld`: the key before it works for `APP_OLD_KEY_HOURS` more. One that leaked is stopped now. */
export const newKeySchema = z.object({ keepOld: z.boolean() })
export type NewKey = z.infer<typeof newKeySchema>

/** The one answer that holds a key. It cannot be asked for again. */
export const appKeySchema = z.object({
  app: appSchema,
  key: z.string(),
  /** What an SDK is given beside the key: this copy of Echo's own address. */
  url: z.string(),
  /** Where a Slack webhook address is asked for. It holds the key. */
  slackUrl: z.string(),
  /** What to paste into its service's webhooks. It holds the key. Null for an app of no service. */
  serviceUrl: z.string().nullable(),
})
export type AppKey = z.infer<typeof appKeySchema>

/** Another picture has another address, so a browser never shows the old one. */
export const appPictureUrl = (appId: string, version: string) =>
  `/api/messaging/apps/${appId}/picture?v=${version}`

// ---- For the app itself --------------------------------------------------------------------------

export const appMeSchema = z.object({
  workspace: z.object({ name: z.string() }),
  app: z.object({ id: z.uuid(), name: z.string(), mayNotify: z.boolean() }),
  channels: z.array(z.object({ id: z.uuid(), name: z.string() })),
})
export type AppMe = z.infer<typeof appMeSchema>

/** The app's own name for a message. */
export const messageKeySchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[\x21-\x7e]+$/, 'Use letters, numbers and signs, with no spaces')

export const postSchema = z
  .object({
    /** A channel's id or name. May be left out by an app with one channel: else 400 `channel_needed`. */
    channel: z.string().trim().min(1).max(100).optional(),
    /** With marks. Shown over the card. */
    text: z.string().trim().max(MESSAGE_BODY_MAX).optional(),
    card: newCardSchema.optional(),
    key: messageKeySchema.optional(),
    /** Reply in the thread of the app's message with this `key`: else 409 `thread_missing`. */
    threadKey: messageKeySchema.optional(),
    urgent: z.boolean().default(false),
  })
  .refine(post => Boolean(post.text || post.card), {
    path: ['text'],
    message: 'Write some text or send a card',
  })
  .refine(post => !post.card?.waiting || Boolean(post.key), {
    path: ['key'],
    message: 'A card that is waiting needs a `key`, to settle it with',
  })
export type Post = z.input<typeof postSchema>

export const postedSchema = z.object({
  id: z.uuid(),
  /** Its address in Echo. */
  url: z.string(),
  /** False when a message with this `key` was there and was changed. */
  created: z.boolean(),
  /** It counted as a mention of everyone in the channel. */
  notified: z.boolean(),
})
export type Posted = z.infer<typeof postedSchema>

export const deletePostQuerySchema = z.object({
  channel: z.string().trim().min(1).max(100).optional(),
})
