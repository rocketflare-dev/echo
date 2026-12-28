/**
 * Asking Echo about one message: contracts. There is no route of its own: the question is a message
 * sent through `../messages` in that message's thread, naming it.
 *
 *   POST /channels/:id/messages   `sendMessageSchema.aboutId` → 409 `about_not_in_thread`
 *
 * - The message asked about is the thread's original or one of its replies, a person's or Echo's, and
 *   not deleted. In a message that does not ask Echo, `aboutId` is ignored
 * - Echo is always given that message, however long the thread. A follow-up, which does not mention Echo
 *   (`../at-echo`), is about the same one
 * - It widens nothing: Echo reads what it does for any other question in that conversation (`../at-echo`)
 */
import { z } from 'zod'

export const ABOUT_TEXT_MAX = 200

/** What a question was asked about, as a line above it. */
export const aboutSchema = z.object({
  id: z.uuid(),
  /** `null`: the thread's original. */
  rootId: z.uuid().nullable(),
  /** Its place, to open it at. */
  seq: z.number().int(),
  /** Who wrote it: a name, `Echo`, or what stands for someone who left. */
  author: z.string(),
  /** Their id; `null` for Echo and for someone who left. An older server leaves it out. */
  authorId: z.uuid().nullable().optional(),
  /** Its first words, with names in place of mentions. Empty once deleted, or for files alone. */
  text: z.string(),
  deleted: z.boolean(),
})
export type About = z.infer<typeof aboutSchema>
