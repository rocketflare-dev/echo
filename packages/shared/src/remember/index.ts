/**
 * "@echo remember this" in a public channel (docs/design/facts-from-chat.md): contracts.
 *
 * - Echo reads the thread it is asked in: all of it, or for a long one the first message and the latest
 *   `REMEMBER_MESSAGES_MAX`. Asked outside a thread: back to the last gap of `QUIET_MINUTES`, as many at most
 * - It saves only what the request points to, at once: the reply lists what was kept and links each thing it is
 *   about (`keptSchema`), where the asker, or an admin, can change it or say it is not right. The asker
 *   is not asked first, unless their workspace has every tool of Echo's ask
 * - Whoever asks chooses what is worth keeping: with no declared key for it, it is kept under one of its own, and
 *   about something of no declared type as `ask-echo.other`
 * - What is kept went through the same checks as a fact from a document, its quote found in the message it
 *   names
 * - Not offered in a private channel, a direct message or Ask Echo, nor while facts from chat are off
 */
import { z } from 'zod'

export const REMEMBER_TOOL = 'remember_facts'
export const REMEMBER_MESSAGES_MAX = 50
export const REMEMBER_FACTS_MAX = 10

/** What a reply's facts are about, for a link to where they are corrected (`entityPath` in kit-contracts). */
export const keptSchema = z.object({ type: z.string(), id: z.string(), name: z.string() })
export type Kept = z.infer<typeof keptSchema>

export const rememberInputSchema = z.object({
  facts: z
    .array(
      z.object({
        type: z
          .string()
          .max(100)
          .describe('The kind of thing it is about: one of the types listed'),
        name: z.string().min(1).max(200).describe('What or whom it is about, by its usual name'),
        key: z
          .string()
          .max(100)
          .describe("One of that type's keys, or one of your own in snake_case"),
        value: z.string().min(1).max(500).describe('The value, a date as YYYY-MM-DD'),
        messageId: z.uuid().describe('The id of the message that says it'),
        quote: z.string().min(1).max(1000).describe('The exact words of that message that say it'),
      })
    )
    .min(1)
    .max(REMEMBER_FACTS_MAX),
})
export type RememberInput = z.infer<typeof rememberInputSchema>
