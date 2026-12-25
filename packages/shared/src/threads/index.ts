/**
 * Threads: contracts. A reply is a message with a `rootId`; replies have no replies. Served under
 * `/api/messaging`:
 *
 *   GET   /channels/:id/messages/:messageId/thread        `messagePageQuerySchema` → `threadPageSchema`
 *   POST  /channels/:id/messages/:messageId/thread/read   `markReadSchema` → 204
 *   GET   /threads                                        `threadListQuerySchema` → `threadListResponseSchema`
 *
 * A reply is sent as any message is (`POST /channels/:id/messages`), with `rootId`.
 *
 * - A reply's `seq` counts within its thread, so it never moves the channel's `lastSeq` and marks no
 *   channel unread. Its `rev` is the channel's: `/changes` carries it, and its original message with it
 * - The people in a thread are the author of the original, whoever replied, and whoever a message in
 *   it mentions, while they are in the channel. Only they see that it has new replies
 * - The original deleted, the thread stays. A deleted message with no replies takes none (409
 *   `message_deleted`)
 */
import { paginatedResponse, paginationQuerySchema } from '@rocketflare/kit-contracts/pagination'
import { z } from 'zod'
import { channelKindSchema, personSchema } from '../channels/index'
import { messagePageSchema, messageSchema } from '../messages/index'

export const threadPageSchema = messagePageSchema.extend({ root: messageSchema })
export type ThreadPage = z.infer<typeof threadPageSchema>

export const threadListQuerySchema = paginationQuerySchema
export type ThreadListQuery = z.infer<typeof threadListQuerySchema>

/** Where a message is, for a list that mixes channels. */
export const messagePlaceSchema = z.object({
  id: z.uuid(),
  kind: channelKindSchema,
  name: z.string().nullable(),
  /** The other people in a direct message; empty for a channel. */
  people: z.array(personSchema),
})
export type MessagePlace = z.infer<typeof messagePlaceSchema>

/** A thread the caller is in; unread first, then the newest reply first. */
export const threadListItemSchema = z.object({ channel: messagePlaceSchema, root: messageSchema })
export type ThreadListItem = z.infer<typeof threadListItemSchema>
export const threadListResponseSchema = paginatedResponse(threadListItemSchema)
export type ThreadListResponse = z.infer<typeof threadListResponseSchema>
