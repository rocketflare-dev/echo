/**
 * The `messaging` domain, shared half (docs/design/boundaries.md). Its contracts are in
 * `../channels`, `../messages`, `../threads`, `../reactions`, `../mentions`, `../files` and `../search`.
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

export const messagingShared = {
  id: MESSAGING_ID,
  label: 'Messaging',
  subjects: [MESSAGING_CHANNEL_SUBJECT],
  jobs: [
    z.object({ type: z.literal(INDEX_THREAD_JOB), payload: indexThreadPayloadSchema }),
    z.object({ type: z.literal(DELETE_FILES_JOB), payload: deleteFilesPayloadSchema }),
  ],
} as const satisfies SharedDomain
