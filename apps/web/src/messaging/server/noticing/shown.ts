/**
 * Messages that Home, decisions and earlier answers show: found by id, and only what this person may open now. They keep
 * ids and never words, so everything that could have changed since is asked here, on every read.
 */
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import type { Person } from '@rocketflare/shared/channels/index'
import { and, eq, inArray, isNotNull, isNull, not } from 'drizzle-orm'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { hasBlocked } from '../blocking/rules'
import { personColumns } from '../channels/service'
import { notEchoConversation } from '../echo/conversation'
import { readableBy } from '../search/readable'
import { plainText } from '../search/text'

/** The most of a message that is shown. */
const SHOWN_MAX = 300

/** On one line, and no longer than is shown. */
export function shortened(words: string): string {
  const text = words.replace(/\s+/g, ' ').trim()
  return text.length > SHOWN_MAX ? `${text.slice(0, SHOWN_MAX - 1)}…` : text
}

export interface ShownMessage {
  id: string
  channelId: string
  rootId: string | null
  seq: number
  author: Person | null
  text: string
  sentAt: Date
}

const m = messagingMessages

type Reader = Pick<PersonCtx, 'db' | 'tenantId' | 'userId'>

const mayBeOpened = (ctx: Reader) =>
  and(
    eq(m.tenantId, ctx.tenantId),
    isNull(m.deletedAt),
    isNull(m.echoState),
    readableBy(ctx),
    notEchoConversation(),
    not(hasBlocked(ctx.db, ctx.tenantId, ctx.userId, m.authorUserId))
  )

/** For a query with `messaging_messages` and `messaging_channels` in its `from`: a person's own words, which this reader may open. */
export const mayBeShown = (ctx: Reader) => and(mayBeOpened(ctx), isNull(m.appId))

/** The same, for an app's card. */
export const cardMayBeShown = (ctx: Reader) =>
  and(mayBeOpened(ctx), isNotNull(m.appId), isNotNull(m.card))

/** Those of `ids` that may be shown. An id that is absent is gone, or not this person's to see. */
export async function shownMessages(
  ctx: PersonCtx,
  ids: readonly string[]
): Promise<Map<string, ShownMessage>> {
  if (!ids.length) return new Map()
  const found = await ctx.db
    .select({
      id: m.id,
      channelId: m.channelId,
      rootId: m.rootId,
      seq: m.seq,
      body: m.body,
      sentAt: m.createdAt,
      authorId: m.authorUserId,
      author: personColumns(ctx),
    })
    .from(m)
    .innerJoin(
      messagingChannels,
      and(eq(messagingChannels.tenantId, m.tenantId), eq(messagingChannels.id, m.channelId))
    )
    .leftJoin(users, eq(users.id, m.authorUserId))
    .where(and(inArray(m.id, [...new Set(ids)]), mayBeShown(ctx)))
  const asText = await plainText(
    ctx.db,
    ctx.tenantId,
    found.map(one => one.body),
    ctx,
    false
  )
  return new Map(
    found.map(({ body, authorId, author, ...one }) => {
      return [one.id, { ...one, author: authorId ? author : null, text: shortened(asText(body)) }]
    })
  )
}
