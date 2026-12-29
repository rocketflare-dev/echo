/**
 * A question that was answered before, answered by Echo in its thread: contracts. Served under `/api/messaging`:
 *
 *   PUT  /earlier-answers/:messageId     `judgeEarlierAnswerSchema` → 204. `messageId` is the question's
 *
 * - Looked for after a person writes in a public channel, outside threads and not to Echo, where the workspace's and their own
 *   switch are on (`../signals-reading`) and so is Ask Echo. Never for a guest. The steps and limits: docs/design/signals-from-chat.md
 * - While it looks, the question carries Echo's `LOOKING_EMOJI` among its reactions. It goes when nothing is found, and when
 *   the answer comes
 * - The answer is a reply of Echo's (`../at-echo`) that everyone reads: who said it, when, and their words. Those are a colleague's
 *   message in a public channel, read again for each reader: gone for all once it is deleted, and for whoever blocked its author
 * - Or a fact the workspace keeps and all of it may read, found by meaning, with the message or the document's words it came from
 * - It begins with the answer in a sentence, written by the workspace's own model from that source alone and checked against it.
 *   Without one it states the fact, or that it was answered before
 * - Its asker alone may judge it (`echo.mayJudge`). `not_helpful` deletes the reply
 * - At most the workspace's `answersADay` for one person in 24 hours (`../signals-reading`). Somebody who replies first is not answered over
 */
import { z } from 'zod'

/** A look that was cut off is over by then: its emoji is no longer drawn, and another may begin. */
export const LOOKING_MINUTES = 5
/** Its wording, and the model an admin may choose for it. */
export const EARLIER_ANSWER_PROMPT = 'messaging-earlier-answer'
export const LOOKING_EMOJI = '\u{1f440}'

/** What the reply says where the words themselves are not, or no longer, the reader's to see. */
export const ANSWERED_BEFORE = 'This was answered before.'

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

interface Said {
  name: string | null
  at: Date
  text: string
}
const saying = ({ name, at, text }: Said) =>
  `${name ?? 'Someone who has left'} said on ${day.format(at)}:\n> ${text}`

/** The reply's text, for a reader who may see the words: the answer in a sentence if there is one, then who said what. */
export const answeredBefore = (said: Said, answer?: string | null) =>
  answer ? `${answer}\n${saying(said)}` : `${ANSWERED_BEFORE} ${saying(said)}`

/** The same for a kept fact, with what it was read from: a message, or a document's words (none if a person typed it). */
export function answeredByFact(
  { about, key, value }: { about: string; key: string; value: string },
  from: Said | { quote: string },
  answer?: string | null
): string {
  if (answer && 'text' in from) return `${answer}\n${saying(from)}`
  const fact = answer ?? `From what the workspace keeps: ${about}, ${key}: ${value}.`
  if ('text' in from) return `${fact} ${saying(from)}`
  return from.quote ? `${fact}\n> ${from.quote}` : fact
}

export const judgeEarlierAnswerSchema = z.object({ verdict: z.enum(['helped', 'not_helpful']) })
export type JudgeEarlierAnswer = z.infer<typeof judgeEarlierAnswerSchema>

/** Look at one message: for an earlier answer to it, and for a decision in it (`../decisions`). Safe to run twice. */
export const EARLIER_ANSWER_JOB = 'messaging.earlier-answer'
export const earlierAnswerPayloadSchema = z.object({
  channelId: z.uuid(),
  messageId: z.uuid(),
  /** A reply, an edit or a post by an app: no answer is looked for. */
  decisionOnly: z.boolean().optional(),
})
export type EarlierAnswerPayload = z.infer<typeof earlierAnswerPayloadSchema>
