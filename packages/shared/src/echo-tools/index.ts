/**
 * Echo using connected services (AI tool connections, integrations) as the person asking: contracts.
 * Served under `/api/messaging`:
 *
 *   POST /channels/:id/messages/:messageId/answer   `answerAskSchema` → `messageSchema`
 *   POST /channels/:id/messages/:messageId/show     → `messageSchema`
 *   GET  /echo-always                               → `echoAlwaysListSchema`
 *   DELETE /echo-always/:id                         → 204
 *
 * - Echo has the tools an agent of the workspace has, in Ask Echo and as @echo anywhere, and each acts
 *   with the asker's rights and their own connection where they have one
 * - Asked where others read, an answer is **private** once the run used a person's own connection. The
 *   search of what everyone there can read, the web, and a service through the connection an admin made
 *   for the whole workspace leave it open. Code decides it from what ran, never the model
 * - The asker may show a private answer to everyone there (`show`). It is not taken back. Anyone else
 *   gets the 404 an absent one gives
 * - A private message is an ordinary one that says whose it is. The asker gets its text; everyone else,
 *   owners and admins included, gets `privateLine`, and none of its sources, services or ask. It is
 *   never searched, indexed or given to Echo for anyone else
 * - A tool that needs approval stops the run (`asking`). The ask is the asker's alone to see and answer:
 *   anyone else gets the 404 an absent one gives. One already answered or expired is 409 `ask_over`
 * - Where the ask says `always`, the asker may approve that tool for good: it no longer asks them, and
 *   nobody else is changed. With a service they connected themselves it is their choice under My
 *   connections; any other is in their own list, to take back, and anyone else's is a 404. An admin's
 *   Off, and a workspace where every tool asks first, stand over it
 * - A connected service may ask a question of its own before it acts (Google: "Send invitations?"). It
 *   is an ask with `choices`, and yes is one of them. A phone app from before them sends none: where
 *   there is one choice that is it, and where there are more nothing is done (409 `choose_one`)
 */
import { z } from 'zod'

/** Why Echo asks before it opens an address of its own choosing, however its tools are set. */
export const OWN_ADDRESS_WHY =
  'Echo chose this address itself: you did not give it, and its search did not return it. It asks each time, so that a web page cannot trick it into sending what it has read here out in a link.'

/** One thing the tool would be given, as the model wrote it: shown as plain text. */
export const echoAskSchema = z.object({
  id: z.string(),
  /** What is asked, in a sentence. */
  question: z.string(),
  details: z.array(z.object({ name: z.string(), value: z.string() })),
  /** A service's own question: the ways to say yes, in its words. Absent: Approve. */
  choices: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  /** Its words for no. Absent: Cancel. */
  decline: z.string().optional(),
  /** Why this one is asked every time, where that is not plain. */
  why: z.string().optional(),
  /** They may answer Always allow, and where they change it later: My connections, or their account page. */
  always: z.enum(['connection', 'account']).optional(),
  /** What its maker says to read before answering Always allow. */
  alwaysWarning: z.string().optional(),
})
export type EchoAsk = z.infer<typeof echoAskSchema>

export const answerAskSchema = z.object({
  askId: z.string().max(200),
  approve: z.boolean(),
  /** The `value` of one of the ask's `choices`. */
  choice: z.string().max(500).optional(),
  /** With `approve`: and do not ask me about this tool again. */
  always: z.boolean().optional(),
})
export type AnswerAsk = z.infer<typeof answerAskSchema>

export const echoAlwaysListSchema = z.object({
  items: z.array(
    z.object({
      id: z.string().uuid(),
      label: z.string(),
      /** The connected service it is of, by the name people know. */
      service: z.string().nullable(),
      since: z.coerce.date(),
    })
  ),
})
export type EchoAlwaysList = z.infer<typeof echoAlwaysListSchema>

/** Whose a private message is. `mine`: the caller's, so `body` is its text. */
export const privateToSchema = z.object({ mine: z.boolean(), name: z.string().nullable() })
export type PrivateTo = z.infer<typeof privateToSchema>

export const PRIVATE_NOTE = 'Only you can see this'
/** The text everyone but the asker gets. */
export const privateLine = (name: string | null) =>
  `Replied privately to ${name ?? 'the person who asked'}.`

/** The services an answer used, by the names their admins gave them. */
export const ECHO_SERVICES_MAX = 5

/** An IANA zone, as a browser names its own. An unknown one is dropped, never refused. */
export const timeZoneSchema = z.string().max(64)
