/**
 * Mentions: contracts. Served under `/api/messaging`:
 *
 *   GET  /mentions          `mentionListQuerySchema` → `mentionListResponseSchema`
 *   GET  /mentions/unread   → `unreadMentionsResponseSchema`
 *
 * A mention is a token in the message's text, `<@user-id>` or `<@channel>`, so a changed name breaks
 * nothing. `messageSchema.mentions` carries the names to show.
 *
 * - `<@channel>` reaches everyone in the channel when it is sent, but the author. In a channel of more
 *   than `CHANNEL_MENTION_OPEN_MAX` people only its creator and the workspace's owners and admins may
 *   use it: 403 `channel_mention_limited`, and nothing is sent
 * - A person who is not in the channel gets nothing until they are in it. Only the author is told, by
 *   `sentMessageSchema.notInChannel`. Leaving the channel hides its mentions again
 * - Mentioning yourself, or an id that is nobody in this workspace, reaches nobody
 * - An edit adds and removes mentions to match the text; deleting the message removes them
 * - Reading the channel, or the thread, up to a message reads the mentions in it
 */
import { paginatedResponse, paginationQuerySchema } from '@rocketflare/kit-contracts/pagination'
import { z } from 'zod'
import { channelKindSchema, personSchema } from '../channels/index'
import { messageSchema } from '../messages/index'

export const CHANNEL_MENTION_OPEN_MAX = 50
export const CHANNEL_MENTION = '<@channel>'
export const personMention = (userId: string) => `<@${userId}>`

export type MentionPart =
  | { kind: 'text'; text: string }
  | { kind: 'person'; userId: string }
  | { kind: 'channel' }
  /** `<@echo>`, the assistant: `../at-echo`. It reaches nobody. */
  | { kind: 'echo' }

/** The text cut at its mentions, in order. The server, the message list and the editor all use it. */
export function splitMentions(body: string): MentionPart[] {
  const token = /<@(channel|echo|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})>/g
  const parts: MentionPart[] = []
  let from = 0
  for (const match of body.matchAll(token)) {
    if (match.index > from) parts.push({ kind: 'text', text: body.slice(from, match.index) })
    const target = match[1] ?? ''
    parts.push(
      target === 'channel' || target === 'echo'
        ? { kind: target }
        : { kind: 'person', userId: target }
    )
    from = match.index + match[0].length
  }
  if (from < body.length) parts.push({ kind: 'text', text: body.slice(from) })
  return parts
}

export const mentionListQuerySchema = paginationQuerySchema
export type MentionListQuery = z.infer<typeof mentionListQuerySchema>

/** A message that reaches the caller, newest first. */
/** Where a message is, for a list that mixes channels. */
export const messagePlaceSchema = z.object({
  id: z.uuid(),
  kind: channelKindSchema,
  name: z.string().nullable(),
  /** The other people in a direct message; empty for a channel. */
  people: z.array(personSchema),
  /** A channel's picture (`../channel-settings`); absent when it has none. */
  pictureUrl: z.string().optional(),
})
export type MessagePlace = z.infer<typeof messagePlaceSchema>

export const mentionSchema = z.object({
  channel: messagePlaceSchema,
  message: messageSchema,
  /** By `<@channel>` alone, not by name. */
  viaChannel: z.boolean(),
  unread: z.boolean(),
})
export type Mention = z.infer<typeof mentionSchema>
export const mentionListResponseSchema = paginatedResponse(mentionSchema).extend({
  unreadCount: z.number().int(),
})
export type MentionListResponse = z.infer<typeof mentionListResponseSchema>

/** `GET /mentions/unread`: the navigation badge, without the list. */
export const unreadMentionsResponseSchema = z.object({ unreadCount: z.number().int() })
export type UnreadMentionsResponse = z.infer<typeof unreadMentionsResponseSchema>

/** It mentions Echo. */
export const asksEcho = (body: string) => splitMentions(body).some(part => part.kind === 'echo')
