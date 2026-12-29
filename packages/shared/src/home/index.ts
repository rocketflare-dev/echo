/**
 * Home, a person's own page: contracts. Served under `/api/messaging`, never to a guest:
 *
 *   GET  /home         → `homeSchema`
 *   PUT  /home/items   `settleItemSchema` → 204: done with it, or bring it back
 *
 * - Everything here is the caller's alone. No owner, admin or platform admin can ask for another person's
 * - Every message is one the caller may open now: leaving a conversation, a deletion, a block or an answer private to
 *   someone else takes it away at once
 * - `mention` and `direct` are asked of the database, and are there with `reading` off. The rest were found by reading
 *   (`../signals-reading`)
 */
import { z } from 'zod'
import { personSchema } from '../channels/index'

/** Query-key root, and the entity nudged to one person when their page has changed. */
export const MESSAGING_HOME_ENTITY = 'messaging:home'
/** Older than this, an item is left out. */
export const HOME_DAYS = 14
/** The most of one list. */
export const HOME_ITEMS_MAX = 50

export const HOME_KINDS = [
  /** The caller said they would do it. */
  'promise',
  /** The caller asked, and nobody has answered. */
  'waiting',
  /** Someone asked the caller: in a direct message, or by name. */
  'asked',
  /** The caller is mentioned by name, and has written nothing there since. */
  'mention',
  /** A direct message the caller has not read. The newest one of each conversation. */
  'direct',
] as const
export const homeKindSchema = z.enum(HOME_KINDS)
export type HomeKind = z.infer<typeof homeKindSchema>

export const homeItemSchema = z.object({
  kind: homeKindSchema,
  channelId: z.uuid(),
  messageId: z.uuid(),
  /** Its thread, when it is a reply. */
  rootId: z.uuid().nullable(),
  seq: z.number().int(),
  author: personSchema.nullable(),
  /** The start of what it says, with names for mentions. */
  text: z.string(),
  sentAt: z.coerce.date(),
})
export type HomeItem = z.infer<typeof homeItemSchema>

export const homeSchema = z.object({
  /** Echo reads the caller's conversations (`noticingSchema`: the workspace's switch and their own). */
  reading: z.boolean(),
  /** The workspace lets it (`noticingSchema.workspace.home`). */
  readingAllowed: z.boolean(),
  /** `asked`, `mention` and `direct`, newest first. One message is here once. */
  needsYou: z.array(homeItemSchema),
  /** `promise`, oldest first. */
  promised: z.array(homeItemSchema),
  /** `waiting`, oldest first. */
  waiting: z.array(homeItemSchema),
})
export type Home = z.infer<typeof homeSchema>

export const settleItemSchema = z.object({
  kind: homeKindSchema,
  messageId: z.uuid(),
  done: z.boolean(),
})
export type SettleItem = z.infer<typeof settleItemSchema>
