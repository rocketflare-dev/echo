/**
 * Ask Echo: contracts. The `ask-echo` domain, shared half.
 *
 * Ask Echo is the kit's chat (`/api/chat`, `/chat`), answering from the messages the person asking may
 * read. This domain is its switch, and @echo's (`../at-echo`): an organisation turns both off in
 * Settings, Domains. While it is off `/api/chat` and `/api/agui` answer 404 `domain_unavailable`, the
 * way in is gone, and @echo answers nobody.
 *
 * Its answers come from one tool, `ASK_ECHO_SEARCH_TOOL`, offered to the chat alone. It reads as the
 * person asking, asked of the database on every call, and gives the model a link to each message.
 */
import type { SharedDomain } from '@rocketflare/kit-contracts/plugins/types'
import { z } from 'zod'

export const ASK_ECHO_ID = 'ask-echo'

/** The `messaging` domain's tool, so it carries that id. */
export const ASK_ECHO_SEARCH_TOOL = 'messaging_search_messages'
export const ASK_ECHO_RESULTS_MAX = 20

export const askEchoSearchInputSchema = z.object({
  query: z.string().trim().min(1).max(500).describe('What to look for, in a few words'),
})
export type AskEchoSearchInput = z.infer<typeof askEchoSearchInputSchema>

export const askEchoSearchOutputSchema = z.object({
  /** Empty: nothing the person may read matches, and the answer must say so. */
  messages: z
    .array(
      z.object({
        /** Opens the message in the app: the link an answer gives. */
        href: z.string().startsWith('/channels/'),
        /** `null` for a direct message. */
        channel: z.string().nullable(),
        author: z.string().nullable(),
        sentAt: z.iso.datetime(),
        text: z.string(),
      })
    )
    .max(ASK_ECHO_RESULTS_MAX),
})
export type AskEchoSearchOutput = z.infer<typeof askEchoSearchOutputSchema>

export const askEchoShared = {
  id: ASK_ECHO_ID,
  label: 'Ask Echo',
} as const satisfies SharedDomain
