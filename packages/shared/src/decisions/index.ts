/**
 * The decisions of a channel, newest first: contracts. Served under `/api/messaging`:
 *
 *   GET     /channels/:id/decisions               `decisionQuerySchema` → `decisionListSchema`
 *   POST    /channels/:id/decisions               `recordDecisionSchema` → 201 `decisionSchema`
 *   PATCH   /channels/:id/decisions/:decisionId   `changeDecisionSchema` → `decisionSchema`
 *   DELETE  /channels/:id/decisions/:decisionId   → 204
 *
 * - A decision is a message in which something was settled. Anyone who may read the channel reads its list; people in the
 *   channel, but no guest, record, change and remove
 * - `suggested`: Echo noticed it, in a public channel, and nobody has said yes. Never in the list of what was decided. It goes when
 *   dismissed, for everyone, and is not suggested again
 * - One message is one decision. Recording what was suggested, or dismissed, records that one
 * - Deleting the message removes its decision. A direct message has no list: 409 `no_decisions_here`
 */
import { paginatedResponse, paginationQuerySchema } from '@rocketflare/kit-contracts/pagination'
import { z } from 'zod'
import { personSchema } from '../channels/index'

export const messagingDecisionsEntity = (channelId: string) => `messaging:decisions.${channelId}`
export const DECISION_WORDS_MAX = 300

export const decisionSchema = z.object({
  id: z.uuid(),
  channelId: z.uuid(),
  state: z.enum(['suggested', 'recorded']),
  message: z.object({
    id: z.uuid(),
    rootId: z.uuid().nullable(),
    seq: z.number().int(),
    author: personSchema.nullable(),
    /** The start of what it says, with names for mentions. */
    text: z.string(),
    sentAt: z.coerce.date(),
  }),
  /** The decision in a person's words, when whoever recorded it wrote any. Never written by Echo. */
  words: z.string().nullable(),
  recordedBy: personSchema.nullable(),
  /** The earlier one it takes the place of. On a suggestion: Echo's guess. */
  replaces: z.object({ id: z.uuid(), text: z.string() }).nullable(),
  /** A later one took its place. */
  replaced: z.boolean(),
})
export type Decision = z.infer<typeof decisionSchema>

export const decisionQuerySchema = paginationQuerySchema.extend({
  state: z.enum(['suggested', 'recorded']).default('recorded'),
})
export type DecisionQuery = z.infer<typeof decisionQuerySchema>
export const decisionListSchema = paginatedResponse(decisionSchema)
export type DecisionList = z.infer<typeof decisionListSchema>

const wordsSchema = z.string().trim().min(1).max(DECISION_WORDS_MAX).nullable()
export const recordDecisionSchema = z.object({
  messageId: z.uuid(),
  words: wordsSchema.optional(),
  /** A recorded decision of the same channel. */
  replacesId: z.uuid().nullable().optional(),
})
export type RecordDecision = z.infer<typeof recordDecisionSchema>

export const changeDecisionSchema = z.object({
  words: wordsSchema.optional(),
  replacesId: z.uuid().nullable().optional(),
})
export type ChangeDecision = z.infer<typeof changeDecisionSchema>
