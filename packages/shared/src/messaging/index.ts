/**
 * The `messaging` domain, shared half (docs/design/boundaries.md). Its contracts are in
 * `../channels`, `../messages`, `../threads`, `../reactions`, `../mentions`, `../files`, `../search` and `../notifications`.
 */
import type { SharedDomain } from '@rocketflare/kit-contracts/plugins/types'
import { z } from 'zod'

export const MESSAGING_ID = 'messaging'

/** The CASL subject: `read` and `create`. Which channel a person may open is decided per channel. */
export const MESSAGING_CHANNEL_SUBJECT = 'MessagingChannel'

/**
 * Query-key roots, and the `entity` of the nudges that refresh them. A nudge about a private channel
 * or a direct message goes only to the people in it, never to the whole workspace.
 */
export const MESSAGING_CHANNELS_ENTITY = 'messaging:channels'
/** The loaded pages of messages. Never nudged: a nudge would read every loaded page again. */
export const MESSAGING_MESSAGES_ENTITY = 'messaging:messages'
/** One root per channel, so a message moves only the tabs that have its channel open. */
export const messagingChangesEntity = (channelId: string) => `messaging:changes.${channelId}`

/** The caller's Mentions list and its badge: nudged only to the people a message reaches. */
export const MESSAGING_MENTIONS_ENTITY = 'messaging:mentions'
/** The caller's Threads list: nudged only to the people in a thread. */
export const MESSAGING_THREADS_ENTITY = 'messaging:threads'

/** Bring one thread's document in the index up to date, or remove it. Safe to run twice. */
export const INDEX_THREAD_JOB = 'messaging.index-thread'
export const indexThreadPayloadSchema = z.object({ channelId: z.uuid(), rootId: z.uuid() })
export type IndexThreadPayload = z.infer<typeof indexThreadPayloadSchema>

/** Remove the stored bytes of files whose rows are gone. Safe to run twice. */
export const DELETE_FILES_JOB = 'messaging.delete-files'
export const deleteFilesPayloadSchema = z.object({
  keys: z.array(z.string().min(1).max(200)).min(1),
})
export type DeleteFilesPayload = z.infer<typeof deleteFilesPayloadSchema>

/** Notify people of one message, a few seconds after it. `deviceIds`: only these, a part of a large send. */
export const PUSH_MESSAGE_JOB = 'messaging.push-message'
export const pushMessagePayloadSchema = z.object({
  channelId: z.uuid(),
  messageId: z.uuid(),
  deviceIds: z.array(z.uuid()).min(1).max(100).optional(),
})
export type PushMessagePayload = z.infer<typeof pushMessagePayloadSchema>

export const messagingShared = {
  id: MESSAGING_ID,
  label: 'Messaging',
  subjects: [MESSAGING_CHANNEL_SUBJECT],
  jobs: [
    z.object({ type: z.literal(INDEX_THREAD_JOB), payload: indexThreadPayloadSchema }),
    z.object({ type: z.literal(DELETE_FILES_JOB), payload: deleteFilesPayloadSchema }),
    z.object({ type: z.literal(PUSH_MESSAGE_JOB), payload: pushMessagePayloadSchema }),
  ],
} as const satisfies SharedDomain
