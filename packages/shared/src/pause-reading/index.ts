/**
 * Facts kept from what is said in public channels (docs/design/facts-from-chat.md). Served under
 * `/api/messaging`:
 *
 *   GET  /chat-facts                               any member → `chatFactsSchema`
 *   PUT  /chat-facts                               admins, `setChatFactsSchema` → `chatFactsSchema`
 *   GET  /chat-facts/source/:factId                → `chatFactSourceSchema`
 *
 * - A thread, or what is said outside threads, is read once nobody has spoken in it for `QUIET_MINUTES`, or
 *   at `UNREAD_MAX` messages not yet read, so a busy one is read too. Never message by message
 * - Public channels only. Private channels, direct messages and Ask Echo keep none, nor do Echo's own answers
 * - A fact is read by the workspace's members, as the message is, and leads back to that message
 * - Editing a message reads its stretch again; deleting one removes what only it said, at once
 * - On, unless an admin turns it off, where the `knowledge-facts` flag is on. Off: nothing more is read, and
 *   everything kept from chat is deleted. Every member is shown which it is
 */
import { z } from 'zod'

export const QUIET_MINUTES = 15
export const UNREAD_MAX = 50

/** The CASL subject. Admins `manage` it. */
export const CHAT_FACTS_SUBJECT = 'ChatFacts'
/** The query-key root, and the `entity` nudged to everyone when it is turned on or off. */
export const MESSAGING_CHAT_FACTS_ENTITY = 'messaging:chat-facts'

/** The `source` of a stretch's document. The kit knows it as `CHAT_FACTS_PREFIX`: it is in no list or search. */
const CHAT_FACTS_PREFIX = 'messaging:chat:'
export const chatFactsSource = (channelId: string) => `${CHAT_FACTS_PREFIX}${channelId}`

export const chatFactsSchema = z.object({
  /** The workspace keeps facts at all (its `knowledge-facts` flag). Without it `on` changes nothing. */
  available: z.boolean(),
  on: z.boolean(),
  /** The caller may change it. */
  mayChange: z.boolean(),
})
export type ChatFacts = z.infer<typeof chatFactsSchema>

export const setChatFactsSchema = z.object({ on: z.boolean() })
export type SetChatFacts = z.infer<typeof setChatFactsSchema>

/** What members are told, in a public channel's details and wherever else it is said. */
export const CHAT_FACTS_NOTICE =
  'Echo keeps facts from public channels, such as who looks after a customer. Private channels and direct messages are never read for this.'
/** Said before an admin turns it off. */
export const CHAT_FACTS_OFF_WARNING =
  'Echo stops keeping facts from public channels, and deletes the ones it has kept from them. Facts from documents stay.'

/** The message a fact came from. 404 once it is gone, or to anyone who may not read it. */
export const chatFactSourceSchema = z.object({
  channelId: z.uuid(),
  messageId: z.uuid(),
  /** The thread it is in, when it is a reply. */
  rootId: z.uuid().nullable(),
  seq: z.number().int(),
})
export type ChatFactSource = z.infer<typeof chatFactSourceSchema>

/** Read one thread, or with no `rootId` what a channel says outside threads, if it is due. Safe to run twice. */
export const READ_CHAT_JOB = 'messaging.read-chat'
export const readChatPayloadSchema = z.object({
  channelId: z.uuid(),
  rootId: z.uuid().nullable(),
  /** An owner or admin asked for it: no waiting for the pause. */
  now: z.boolean().optional(),
})
export type ReadChatPayload = z.infer<typeof readChatPayloadSchema>
