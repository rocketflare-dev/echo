/**
 * The decisions of a channel, newest first: contracts. Served under `/api/messaging`:
 *
 *   GET     /channels/:id/decisions               `decisionQuerySchema` → `decisionListSchema`
 *   GET     /channels/:id/decisions/marks         → `decisionMarksSchema`, which messages are one
 *   POST    /channels/:id/decisions               `recordDecisionSchema` → 201 `decisionSchema`
 *   PATCH   /channels/:id/decisions/:decisionId   `changeDecisionSchema` → `decisionSchema`
 *   DELETE  /channels/:id/decisions/:decisionId   → 204
 *
 * - A decision is a message in which something was settled. Anyone who may read the channel reads its list; people in the
 *   channel, but no guest, record, change and remove
 * - `suggested`: Echo noticed it, in a public channel, and nobody has said yes. Never in the list of what was decided. It goes when
 *   dismissed, for everyone, and is not suggested again
 * - Most stand until somebody changes them. One for a single occasion has a `lastDay`: after it the decision is `over`, which keeps
 *   it in the list and answers no question. Echo guesses the day on a suggestion, and a person may change or clear it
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
  /** `2027-01-01`, for one occasion alone. `null`: it stands until it is changed. */
  lastDay: z.iso.date().nullable(),
  /** Its last day has ended, wherever the reader is. */
  over: z.boolean(),
})
export type Decision = z.infer<typeof decisionSchema>

export const decisionQuerySchema = paginationQuerySchema.extend({
  /** `holding`: of the recorded ones, those neither replaced nor over. */
  state: z.enum(['suggested', 'recorded', 'holding']).default('recorded'),
  /** This one alone. */
  id: z.uuid().optional(),
})
export type DecisionQuery = z.infer<typeof decisionQuerySchema>
export const decisionListSchema = paginatedResponse(decisionSchema)
export type DecisionList = z.infer<typeof decisionListSchema>

/** The newest: an older message is a decision still, and is not marked. */
export const DECISION_MARKS_MAX = 1000
/** The recorded decisions of a channel by their messages, without a word of them. */
export const decisionMarksSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      messageId: z.uuid(),
      /** Neither replaced nor over. */
      holds: z.boolean(),
    })
  ),
})
export type DecisionMarks = z.infer<typeof decisionMarksSchema>
export type DecisionMark = DecisionMarks['items'][number]

const wordsSchema = z.string().trim().min(1).max(DECISION_WORDS_MAX).nullable()
export const recordDecisionSchema = z.object({
  messageId: z.uuid(),
  words: wordsSchema.optional(),
  /** A recorded decision of the same channel. */
  replacesId: z.uuid().nullable().optional(),
  /** Left out, a suggestion keeps Echo's guess. */
  lastDay: z.iso.date().nullable().optional(),
})
export type RecordDecision = z.infer<typeof recordDecisionSchema>

export const changeDecisionSchema = z.object({
  words: wordsSchema.optional(),
  replacesId: z.uuid().nullable().optional(),
  lastDay: z.iso.date().nullable().optional(),
})
export type ChangeDecision = z.infer<typeof changeDecisionSchema>
