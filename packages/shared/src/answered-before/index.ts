/**
 * A question that was answered before, shown to the person who asked and to nobody else: contracts. Served under
 * `/api/messaging`:
 *
 *   GET  /channels/:id/earlier-answers   → `earlierAnswersSchema`: the caller's own, of their latest questions there
 *   PUT  /earlier-answers/:messageId     `judgeEarlierAnswerSchema` → 204
 *
 * - Looked for after a person writes in a public channel, outside threads and not to Echo, where the workspace's and their own
 *   switch are on (`../signals-reading`). Never for a guest. The steps and limits: docs/design/signals-from-chat.md
 * - What is shown is a colleague's own message, from a public channel, which the caller may open now: not deleted, nor by
 *   someone they blocked. Unsure, or a failure: nothing is shown
 * - At most `EARLIER_ANSWERS_A_DAY` for one person. It goes once somebody replies to the question, or the caller closes it
 */
import { z } from 'zod'
import { personSchema } from '../channels/index'

/** Query-key root, and the entity nudged to the person who asked. */
export const MESSAGING_EARLIER_ANSWERS_ENTITY = 'messaging:earlier-answers'
export const EARLIER_ANSWERS_A_DAY = 5

export const earlierAnswerSchema = z.object({
  /** The caller's question. */
  messageId: z.uuid(),
  answer: z.object({
    channelId: z.uuid(),
    messageId: z.uuid(),
    rootId: z.uuid().nullable(),
    seq: z.number().int(),
    author: personSchema.nullable(),
    text: z.string(),
    sentAt: z.coerce.date(),
  }),
})
export type EarlierAnswer = z.infer<typeof earlierAnswerSchema>
export const earlierAnswersSchema = z.object({ items: z.array(earlierAnswerSchema) })
export type EarlierAnswers = z.infer<typeof earlierAnswersSchema>

/** Either way it is not shown again. */
export const judgeEarlierAnswerSchema = z.object({
  verdict: z.enum(['helped', 'not_helpful', 'closed']),
})
export type JudgeEarlierAnswer = z.infer<typeof judgeEarlierAnswerSchema>

/** Look for an earlier answer to one message. Safe to run twice. */
export const EARLIER_ANSWER_JOB = 'messaging.earlier-answer'
export const earlierAnswerPayloadSchema = z.object({ channelId: z.uuid(), messageId: z.uuid() })
export type EarlierAnswerPayload = z.infer<typeof earlierAnswerPayloadSchema>
