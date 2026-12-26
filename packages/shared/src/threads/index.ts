/**
 * Threads: contracts. A reply is a message with a `rootId`; replies have no replies. Served under
 * `/api/messaging`:
 *
 *   GET   /channels/:id/messages/:messageId/thread        `messagePageQuerySchema` → `threadPageSchema`
 *   POST  /channels/:id/messages/:messageId/thread/read   `markReadSchema` → 204
 *
 * A reply is sent as any message is (`POST /channels/:id/messages`), with `rootId`.
 *
 * - A reply's `seq` counts within its thread, so it never moves the channel's `lastSeq` and marks no
 *   channel unread. Its `rev` is the channel's: `/changes` carries it, and its original message with it
 * - The people in a thread are the author of the original, whoever replied, and whoever a message in
 *   it mentions, while they are in the channel. Only they see that it has new replies
 * - Reading one is told to the reader's own devices (`threadReadHintSchema` in `messaging/index`): it moves
 *   no `rev`, so `/changes` never carries it. The original's `thread.lastReadSeq` is how far they have read
 * - The original deleted, the thread stays. A deleted message with no replies takes none (409
 *   `message_deleted`)
 */
import type { z } from 'zod'
import { messagePageSchema, messageSchema } from '../messages/index'

export const threadPageSchema = messagePageSchema.extend({ root: messageSchema })
export type ThreadPage = z.infer<typeof threadPageSchema>
