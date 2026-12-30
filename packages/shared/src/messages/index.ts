/**
 * Messages: contracts. Served under `/api/messaging`:
 *
 *   GET    /channels/:id/messages              `messagePageQuerySchema` → `messagePageSchema`
 *   GET    /channels/:id/changes               `messageChangesQuerySchema` → `messageChangesSchema`
 *   POST   /channels/:id/messages              `sendMessageSchema` → 201 `sentMessageSchema` (200 for a retry)
 *   PATCH  /channels/:id/messages/:messageId   `editMessageSchema` → `sentMessageSchema`
 *   DELETE /channels/:id/messages/:messageId   → `messageSchema`, its text gone
 *   POST   /channels/:id/read                  `markReadSchema` → 204
 *
 * Built for a channel with years of messages. Two numbers, both counted per channel:
 * - `seq` is a message's place and never moves. Pages are cut by it, never by an offset or a total
 * - `rev` goes up with every send, edit and delete. A nudge, or a reconnection, asks for what
 *   changed since the last `rev` seen, so a live update never re-reads the pages already loaded
 *
 * The channel's pages hold no replies; `/changes` holds both. Threads, reactions and mentions: `../threads`,
 * `../reactions`, `../mentions`. Files: `../files`.
 *
 * Who may do what: readers of the channel read; people in it post; the author edits and deletes their
 * own; an owner or admin may also delete, never edit, anyone's in a public channel.
 */
import { z } from 'zod'
import { aboutSchema } from '../ask-about/index'
import { echoReplySchema } from '../at-echo/index'
import { messageCardSchema } from '../cards/index'
import { timeZoneSchema } from '../echo-tools/index'
import { MESSAGE_FILES_MAX, messageFileSchema } from '../files/index'
import { reactionSchema } from '../reactions/index'

export const MESSAGE_BODY_MAX = 8000
export const MESSAGE_PAGE_DEFAULT = 50
export const MESSAGE_PAGE_MAX = 100
/** Beyond this many changes the answer is `reset`: load the newest page again instead. */
export const MESSAGE_CHANGES_MAX = 200

const seqSchema = z.coerce.number().int().min(0)

const personSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
})

export const messageSchema = z.object({
  id: z.uuid(),
  channelId: z.uuid(),
  /** The id the sender's browser made, which joins the message shown at once to the saved one. */
  clientId: z.uuid(),
  /** The message this one replies to; `null` for a message in the channel itself. */
  rootId: z.uuid().nullable(),
  /** Its place in the channel or, for a reply, in its thread. */
  seq: z.number().int(),
  rev: z.number().int(),
  /**
   * `null` once the person's account is gone, and when Echo wrote it. When an app wrote it (`app`), the app's own id,
   * name and picture, so that a phone which knows no apps names it rightly.
   */
  author: personSchema.nullable(),
  /** Set when an app wrote it (`../apps`): it has no profile, and cannot be blocked. */
  app: z.object({ id: z.uuid() }).optional(),
  /** The connected AI app a person posted it through, such as Claude: as that app names itself. */
  via: z.string().optional(),
  /**
   * What the author is now: a guest, wherever they wrote and though they have left since; or, in a community
   * channel, one of the workspace's own people. Left out of everybody else's.
   */
  authorIs: z.enum(['guest', 'team']).optional(),
  /** Set when Echo wrote it (`../at-echo`). */
  echo: echoReplySchema.nullable(),
  /** On a question asked about one message (`../ask-about`): which. Left out of every other. */
  about: aboutSchema.optional(),
  /** Plain text; empty once deleted. With a card, the same words as the card's. */
  body: z.string(),
  /** To be drawn in place of `body` (`../cards`). */
  card: messageCardSchema.optional(),
  createdAt: z.coerce.date(),
  editedAt: z.coerce.date().nullable(),
  deletedAt: z.coerce.date().nullable(),
  /** Its thread; `null` before the first reply, and on a reply. */
  thread: z
    .object({
      /** Deleted replies aside. */
      replyCount: z.number().int(),
      lastSeq: z.number().int(),
      lastReplyAt: z.coerce.date(),
      /** Who replied last, newest first: a few faces, from the thread's latest replies only. */
      repliers: z.array(personSchema),
      /**
       * Echo is among the last to reply: how many of `repliers` replied after it. Left out when it is
       * not, and by an older server.
       */
      echoAt: z.number().int().optional(),
      /** The caller is in this thread and has not read all of it. */
      unread: z.boolean(),
      /** How far the caller has read it; `null` when they are not in it. An older server leaves it out. */
      lastReadSeq: z.number().int().nullable().optional(),
    })
    .nullable(),
  reactions: z.array(reactionSchema),
  /** In the order they were attached; empty once deleted. */
  files: z.array(messageFileSchema),
  /** The people its text mentions, to show each `<@id>` as a name. */
  mentions: z.array(z.object({ id: z.uuid(), name: z.string().nullable() })),
})
export type Message = z.infer<typeof messageSchema>

/** What the author gets back, and nobody else. */
export const sentMessageSchema = messageSchema.extend({
  /** People it mentions who are not in the channel, so it has not reached them. */
  notInChannel: z.array(z.object({ id: z.uuid(), name: z.string().nullable() })),
})
export type SentMessage = z.infer<typeof sentMessageSchema>

/** At most one of the three; none gives the newest page. */
export const messagePageQuerySchema = z
  .object({
    before: seqSchema.optional(),
    after: seqSchema.optional(),
    /** A page with this message in its middle: the first unread one, or a linked one. */
    around: seqSchema.optional(),
    limit: z.coerce.number().int().min(1).max(MESSAGE_PAGE_MAX).default(MESSAGE_PAGE_DEFAULT),
  })
  .refine(q => [q.before, q.after, q.around].filter(v => v !== undefined).length <= 1, {
    message: 'Use only one of before, after and around',
  })
export type MessagePageQuery = z.infer<typeof messagePageQuerySchema>

export const messagePageSchema = z.object({
  /** Oldest first. */
  items: z.array(messageSchema),
  hasOlder: z.boolean(),
  hasNewer: z.boolean(),
  /** The channel's `rev`, read before the messages: ask for changes from here. */
  rev: z.number().int(),
})
export type MessagePage = z.infer<typeof messagePageSchema>

export const messageChangesQuerySchema = z.object({ since: seqSchema })
export type MessageChangesQuery = z.infer<typeof messageChangesQuerySchema>

export const messageChangesSchema = z.object({
  /** New, edited and deleted messages in `rev` order; empty when `reset`. */
  items: z.array(messageSchema),
  rev: z.number().int(),
  reset: z.boolean(),
})
export type MessageChanges = z.infer<typeof messageChangesSchema>

export const messageBodySchema = z
  .string()
  .max(MESSAGE_BODY_MAX)
  .refine(body => body.trim().length > 0, 'Write a message first')

/** A retry sends the same `clientId`, and gets the message already saved. */
export const sendMessageSchema = z
  .object({
    clientId: z.uuid(),
    /** May be empty when there are files. */
    body: z.string().max(MESSAGE_BODY_MAX),
    /** Reply in this message's thread. */
    rootId: z.uuid().optional(),
    /** The message in this thread that a question to Echo is about (`../ask-about`). */
    aboutId: z.uuid().optional(),
    /** Where the sender is, for a question to Echo that names a day or a time. */
    timeZone: timeZoneSchema.optional(),
    /** The caller's own confirmed uploads to this channel, not yet in a message. */
    fileIds: z
      .array(z.uuid())
      .max(MESSAGE_FILES_MAX)
      .refine(ids => new Set(ids).size === ids.length, 'Each file once')
      .optional(),
  })
  .refine(m => m.body.trim().length > 0 || Boolean(m.fileIds?.length), {
    path: ['body'],
    message: 'Write a message first',
  })
export type SendMessage = z.infer<typeof sendMessageSchema>

export const editMessageSchema = z.object({ body: messageBodySchema })
export type EditMessage = z.infer<typeof editMessageSchema>

/** Read up to here. It only ever moves forward. */
export const markReadSchema = z.object({ seq: z.number().int().min(0) })
export type MarkRead = z.infer<typeof markReadSchema>
