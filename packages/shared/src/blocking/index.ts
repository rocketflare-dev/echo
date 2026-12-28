/**
 * Blocking a person, in one workspace. Served under `/api/messaging`:
 *
 *   GET     /blocks            → `blocksSchema`: whom the caller has blocked
 *   PUT     /blocks/:userId    → 204
 *   DELETE  /blocks/:userId    → 204
 *
 * While one of two people blocks the other:
 *
 * - neither can write in the direct message of just those two, nor start it: 403 `direct_message_closed`, the same
 *   for both, which does not say who blocked. What was said there stays
 * - what the blocked person writes notifies the other nowhere, and their mention is not in the other's Mentions
 * - their messages elsewhere are covered on the other's screen, until shown. The screens do it from this list
 *
 * Channels and group direct messages go on for both. The blocked person is told nothing. Nobody can block
 * themselves or Echo. Leaving the workspace forgets their blocks both ways.
 */
import { z } from 'zod'
import { personSchema } from '../channels/index'

/** Query-key root, and the entity nudged to the person who blocks, on their other devices. */
export const MESSAGING_BLOCKS_ENTITY = 'messaging:blocks'

export const DIRECT_MESSAGE_CLOSED = 'direct_message_closed'
export const DIRECT_MESSAGE_CLOSED_WORDS = 'You cannot send direct messages to this person.'

/** In place of a covered message. */
export const BLOCKED_MESSAGE_WORDS = 'Message from someone you blocked'

export const blocksSchema = z.object({ items: z.array(personSchema) })
export type Blocks = z.infer<typeof blocksSchema>
