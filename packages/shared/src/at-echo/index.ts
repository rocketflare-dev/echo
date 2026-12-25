/**
 * @echo: contracts. The assistant, called from a conversation. It has no route: it answers a message
 * sent through `../messages`, and its reply is a message there, with `echo` set.
 *
 * - `<@echo>` in a message by a person in the channel or direct message asks it. It replies in that
 *   message's thread. An edit asks nothing
 * - In a thread it has replied in, the person it last answered asks again without the mention, as long
 *   as nobody else has posted since and the message mentions nobody
 * - The reply is saved at once, `thinking`, and filled in later: one per question
 * - It reads public channels and the conversation it was asked in, whoever asked, and only what the
 *   asker may read. Its own messages are never searched, indexed or given as a source
 * - Only the asker may open the run behind an answer
 */
import { z } from 'zod'

export const ECHO_MENTION = '<@echo>'
export const ECHO_NAME = 'Echo'

export const ECHO_AGENT = 'messaging.echo'
export const ECHO_PROMPT = 'messaging-echo'
/** What @echo may spend for one organisation in a UTC day. Ask Echo has its own: `CHAT_TENANT_DAILY_COST_USD`. */
export const ECHO_DAILY_COST_USD = 10
export const ECHO_SOURCES_MAX = 5

/** Start the run that answers one message. Safe to run twice. */
export const ASK_ECHO_JOB = 'messaging.ask-echo'
export const askEchoPayloadSchema = z.object({
  channelId: z.uuid(),
  /** The question. */
  messageId: z.uuid(),
})
export type AskEchoPayload = z.infer<typeof askEchoPayloadSchema>

/** The run's input: ids only, read again when it runs. */
export const echoInputSchema = askEchoPayloadSchema
export const echoOutputSchema = z.object({
  /** `false`: nothing it may read answers this, and `text` says so. */
  found: z.boolean(),
  text: z.string().min(1),
  /** The messages the answer came from; empty when `found` is false. */
  sourceIds: z.array(z.uuid()).max(ECHO_SOURCES_MAX),
})
export type EchoOutput = z.infer<typeof echoOutputSchema>

/** `limit`: the day's spending was reached. `failed` and `limit` say so in the message's text. */
export const echoStateSchema = z.enum(['thinking', 'answered', 'failed', 'limit'])
export type EchoState = z.infer<typeof echoStateSchema>

/** On a message Echo wrote; its `author` is `null`. */
export const echoReplySchema = z.object({
  state: echoStateSchema,
  /** Only what the reader may open and is still there. */
  sources: z.array(
    z.object({
      id: z.uuid(),
      channelId: z.uuid(),
      /** `null` for a direct message. */
      channelName: z.string().nullable(),
      rootId: z.uuid().nullable(),
      seq: z.number().int(),
    })
  ),
})
export type EchoReply = z.infer<typeof echoReplySchema>
