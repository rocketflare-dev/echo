/** What the message box says, looks for and leaves on the phone. Pure. */
import { type About, aboutSchema } from '@rocketflare/shared/ask-about/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import { channelTitle } from '@rocketflare/shared/channels/names'
import { type Named, toWire } from '@rocketflare/shared/mentions/draft'
import { emoticon, SIGNS_TYPED } from '@rocketflare/shared/reactions/emoticons'
import { z } from 'zod'

/** What the empty box says. Only a public channel has a `#`: a private one has a lock everywhere. */
export function labelOf(channel: Channel, rootId: string | null): string {
  if (channel.withEcho) return rootId ? 'Ask a follow-up' : 'Ask Echo a question'
  if (rootId) return 'Reply in thread'
  return `Message ${channel.kind === 'public' ? '#' : ''}${channelTitle(channel)}`
}

/** What is written, as it would be sent. */
export interface Draft {
  body: string
  /** The people it mentions, by the names they were given. */
  mentions: Named[]
  /** The message the question is about. */
  about?: About
}
export const EMPTY_DRAFT: Draft = { body: '', mentions: [] }

/** What follows an `@` or a `:` at the caret. */
export interface Query {
  indicator: string
  q: string
}
/** The name in `:tada`, once it is long enough to look for: `10:30` and `:)` are not one. A workspace's own may start with a number. */
export const emojiIn = (query: Query | null) =>
  query?.indicator === ':'
    ? (/^([a-z][\w+-]+|\d+[a-z_-][\w+-]*|[+-]1):?$/i.exec(query.q)?.[1] ?? null)
    : null
/** `:tada:`, written out. */
export const isClosed = (query: Query | null) => emojiIn(query) !== null && query?.q.at(-1) === ':'
/** The emoji of a `:)` just typed. The box tells only of what follows a `:`; other faces turn as the message is sent. */
export function faceIn(query: Query | null): string | undefined {
  const typed = query?.indicator === ':' ? `:${query.q}` : ''
  return SIGNS_TYPED.test(typed) ? emoticon(typed) : undefined
}

const draftSchema = z.object({
  body: z.string(),
  mentions: z.array(z.object({ id: z.string(), name: z.string().nullable() })),
  about: aboutSchema.optional().catch(undefined),
})
/** As the app kept it before the box could format. */
const olderSchema = z
  .object({
    text: z.string(),
    mentions: z.array(
      z.object({ start: z.number().int(), end: z.number().int(), target: z.string() })
    ),
  })
  .transform(
    (draft): Draft => ({
      body: toWire(draft),
      mentions: draft.mentions.map(({ start, end, target }) => ({
        id: target,
        name: draft.text.slice(start + 1, end),
      })),
    })
  )

export const draftName = (channelId: string, rootId: string | null) =>
  `draft-${rootId ?? channelId}`
/** The phone keeps text. Nothing written is nothing to keep. */
export const draftToKeep = (draft: Draft) => (draft.body.trim() ? JSON.stringify(draft) : '')
export function keptDraft(text: string): Draft {
  try {
    return z.union([draftSchema, olderSchema]).parse(JSON.parse(text))
  } catch {
    return EMPTY_DRAFT
  }
}
