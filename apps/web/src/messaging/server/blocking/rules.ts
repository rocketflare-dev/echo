/**
 * What a block changes, for the services that write and read messages. It imports none of them, so any of
 * them may import it (`@rocketflare/shared/blocking/index`).
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import {
  DIRECT_MESSAGE_CLOSED,
  DIRECT_MESSAGE_CLOSED_WORDS,
} from '@rocketflare/shared/blocking/index'
import { type AnyColumn, and, eq, exists, not, or, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingBlocks,
  messagingMentions,
  messagingMessages,
} from '../../db/schema'
import { isEchoConversation } from '../echo/conversation'
import { refuseUnsharedGuest } from '../guests/rules'
import type { Db } from '../store'

/**
 * 403 in the direct message of two people, one of whom blocks the other: the same words for both. And in
 * one with a guest who no longer shares a private channel with somebody in it (`../guests/rules.ts`). Any
 * other channel is answered from the row in hand, with no query.
 */
export async function refuseClosedDirectMessage(
  db: Db,
  ctx: RequestCtx,
  channel: Pick<MessagingChannelRow, 'kind' | 'dmKey'>,
  /** Runs first when it is closed: a retry of what was saved before the block is not refused. */
  unless?: () => Promise<void>
): Promise<void> {
  if (channel.kind !== 'dm' || isEchoConversation(channel)) return
  const people = channel.dmKey?.split(',') ?? []
  const [one, two, more] = people
  if (!one || !two) return
  await refuseUnsharedGuest(db, ctx, people, unless)
  if (more) return
  const b = messagingBlocks
  const [block] = await db
    .select({ userId: b.userId })
    .from(b)
    .where(
      and(
        eq(b.tenantId, ctx.tenantId),
        or(
          and(eq(b.userId, one), eq(b.blockedUserId, two)),
          and(eq(b.userId, two), eq(b.blockedUserId, one))
        )
      )
    )
    .limit(1)
  if (!block) return
  await unless?.()
  ctx.forbidden(DIRECT_MESSAGE_CLOSED_WORDS, DIRECT_MESSAGE_CLOSED)
}

/** `reader` has blocked `author`: for a `where`. No author (Echo) is blocked by nobody. */
export function hasBlocked(
  db: Db,
  tenantId: string,
  reader: string | AnyColumn,
  author: AnyColumn
) {
  const b = messagingBlocks
  return exists(
    db
      .select({ one: sql`1` })
      .from(b)
      .where(and(eq(b.tenantId, tenantId), eq(b.userId, reader), eq(b.blockedUserId, author)))
  )
}

/**
 * For a query with `messaging_mentions` in its `from`: not one written by someone its person has
 * blocked. Asked on each read, so the mention is back if they unblock.
 */
export function mentionNotBlocked(db: Db, tenantId: string) {
  const n = messagingMentions
  const m = messagingMessages
  const b = messagingBlocks
  return not(
    exists(
      db
        .select({ one: sql`1` })
        .from(b)
        .innerJoin(m, and(eq(m.tenantId, b.tenantId), eq(m.authorUserId, b.blockedUserId)))
        .where(
          and(
            eq(b.tenantId, tenantId),
            eq(b.userId, n.userId),
            eq(m.channelId, n.channelId),
            eq(m.id, n.messageId)
          )
        )
    )
  )
}
