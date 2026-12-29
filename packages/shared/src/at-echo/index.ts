/**
 * Echo, the assistant: contracts. It answers a message sent through `../messages`, and its reply is a
 * message there, with `echo` set. There are two ways to ask it.
 *
 * **Ask Echo**, the person's own conversation with it: a direct message (`channelSchema.withEcho`) with
 * nobody else in it, made on first use, one per person.
 *
 *   POST  /direct-messages/echo         → `channelSchema` (200 when it exists, else 201)
 *   POST  /direct-messages/echo/clear   → 204: every message in it is deleted for good
 *
 * - Both are 404 `domain_unavailable` while Ask Echo is off, and so is sending there. It is never in
 *   `GET /channels`, nor in a list of threads, mentions or search results
 * - Every message in it asks Echo: one in the conversation starts a thread, and each reply there asks
 *   again. Echo knows that thread and nothing of the others, so what it is given does not grow
 * - It reads everything the asker may read, because only they see the answer. Nothing said in it is
 *   indexed, searched or given as a source
 *
 * **@echo**, in any other conversation:
 *
 * - `<@echo>` in a message by a person in the channel or direct message asks it. It replies in that
 *   message's thread. An edit asks nothing
 * - In a thread it has replied in, the person it last answered asks again without the mention, as long
 *   as nobody else has posted since and the message mentions nobody
 * - It reads public channels and the conversation it was asked in, whoever asked, and only what the
 *   asker may read
 * - A guest (`../guests`) never asks it. Where a guest is in the conversation it reads that one alone,
 *   no document and no fact
 *
 * Either way:
 *
 * - It also reads the Knowledge base's documents and the facts kept from them: in Ask Echo those the asker may
 *   open, anywhere else only those open to the whole workspace, whoever asks
 * - The reply is saved at once, `thinking`, and filled in later: one per question
 * - Its own messages are never searched, indexed or given as a source
 * - Only the asker may open the run behind an answer (owners and admins see an outline with no words), sees its steps as they are taken (`../echo-steps`), and may
 *   stop it: POST /channels/:id/messages/:messageId/stop → `messageSchema`. To anyone else that is a 404
 */
import { z } from 'zod'
import {
  ECHO_SERVICES_MAX,
  echoAskSchema,
  privateToSchema,
  timeZoneSchema,
} from '../echo-tools/index'
import { keptSchema, REMEMBER_FACTS_MAX } from '../remember/index'

export const ECHO_MENTION = '<@echo>'
export const ECHO_NAME = 'Echo'
/** Questions to begin with, sent as they are. */
export const ECHO_EXAMPLES = [
  'What did we decide this week?',
  'What is still waiting on an answer?',
  'Where did we talk about the offsite?',
]

export const ECHO_AGENT = 'messaging.echo'
export const ECHO_PROMPT = 'messaging-echo'
/** What Echo may spend for one organisation in a UTC day, however it is asked. */
export const ECHO_DAILY_COST_USD = 20
export const ECHO_SOURCES_MAX = 5

/** Start the run that answers one message. Safe to run twice. */
export const ASK_ECHO_JOB = 'messaging.ask-echo'
export const askEchoPayloadSchema = z.object({
  channelId: z.uuid(),
  /** The question. */
  messageId: z.uuid(),
  /** The message its thread is under, where that is another. */
  rootId: z.uuid().optional(),
  /** The asker's, so "tomorrow at 9" is theirs. Left out: UTC. */
  timeZone: timeZoneSchema.optional(),
})
export type AskEchoPayload = z.infer<typeof askEchoPayloadSchema>

/** The run's input: ids only, read again when it runs. */
export const echoInputSchema = askEchoPayloadSchema
export const echoOutputSchema = z.object({
  /** `false`: nothing it may read answers this, and `text` says so. */
  found: z.boolean(),
  text: z.string().min(1),
  /** The messages and Knowledge base documents the answer came from; empty when `found` is false. */
  sourceIds: z.array(z.uuid()).max(ECHO_SOURCES_MAX),
  /** The facts it saved when asked to remember something (`../remember`). */
  keptIds: z.array(z.uuid()).max(REMEMBER_FACTS_MAX).optional(),
  /** The connected services it used (`../echo-tools`). */
  services: z.array(z.string()).max(ECHO_SERVICES_MAX).default([]),
  /** It used something not everyone in the conversation can read. */
  private: z.boolean().default(false),
  /** A guest was in the conversation as it started, so it was made from that conversation alone. */
  withGuest: z.boolean().optional(),
})
export type EchoOutput = z.infer<typeof echoOutputSchema>

/**
 * `asking`: it waits for the asker to approve something (`ask`). `limit`: the day's spending was reached. `failed` and `limit` say so in
 * the message's text.
 */
export const echoStateSchema = z.enum(['thinking', 'asking', 'answered', 'failed', 'limit'])
export type EchoState = z.infer<typeof echoStateSchema>

/** What an answer spent. `costMicrocents` (1e-8 USD) is null where the model has no known price. */
export const spentSchema = z.object({
  tokens: z.number().int().nonnegative(),
  costMicrocents: z.number().int().nonnegative().nullable(),
})
export type Spent = z.infer<typeof spentSchema>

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
  /** The Knowledge base documents it came from, as `sources`: only what the reader may open. */
  documents: z.array(z.object({ id: z.uuid(), title: z.string() })).optional(),
  /** What it kept facts about, when asked to remember something: only what is still kept. */
  kept: z.array(keptSchema).optional(),
  /** Set when only the asker may read it (`../echo-tools`). */
  privateTo: privateToSchema.optional(),
  /** The connected services the answer used. */
  services: z.array(z.string()).optional(),
  /**
   * What the run behind it spent in all, whatever its end: set a moment after the answer, and told to the asker as it
   * grows (`../echo-steps`). Left out for a guest, and where no run answered.
   */
  spent: spentSchema.optional(),
  /** What waits for the caller's approval, while `asking`. */
  ask: echoAskSchema.optional(),
  /** While `thinking`: the caller asked, so they may stop it. */
  mayStop: z.boolean().optional(),
  /** An earlier answer (`../answered-before`) to the caller's question, which they have not judged. */
  mayJudge: z.boolean().optional(),
})
export type EchoReply = z.infer<typeof echoReplySchema>
