/** The caller's Mentions list: what reaches them in channels they are in now. */

import { pageWindow, type RequestCtx } from '@rocketflare/kit-sdk/http'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import type { Mention, MentionListQuery } from '@rocketflare/shared/mentions/index'
import { and, count, desc, eq, isNull, not, sql } from 'drizzle-orm'
import {
  messagingApps,
  messagingChannelMembers,
  messagingChannels,
  messagingMentions,
  messagingMessages,
} from '../../db/schema'
import { requireWorkspaceMember } from '../access'
import { hasBlocked, mentionNotBlocked } from '../blocking/rules'
import { toMessages } from '../extras'
import { readsChannel } from '../guests/rules'
import { placesOf } from '../places'
import { appColumns, appOfMessage, authorIs } from '../store'

/** Someone outside the channel has rows that stay hidden until they are in it. */
const present = and(
  eq(messagingChannelMembers.tenantId, messagingMentions.tenantId),
  eq(messagingChannelMembers.channelId, messagingMentions.channelId),
  eq(messagingChannelMembers.userId, messagingMentions.userId)
)

const ofMention = and(
  eq(messagingChannels.tenantId, messagingMentions.tenantId),
  eq(messagingChannels.id, messagingMentions.channelId)
)

/** For the navigation badge: reads the unread ones alone. */
export async function countUnreadMentions(ctx: RequestCtx): Promise<number> {
  await requireWorkspaceMember(ctx)
  const n = messagingMentions
  const [found] = await ctx.db
    .select({ unread: count() })
    .from(n)
    .innerJoin(messagingChannelMembers, present)
    .innerJoin(messagingChannels, ofMention)
    .where(
      and(
        eq(n.tenantId, ctx.tenantId),
        eq(n.userId, ctx.userId),
        readsChannel(ctx),
        isNull(n.readAt),
        mentionNotBlocked(ctx.db, ctx.tenantId, ctx.userId)
      )
    )
  return found?.unread ?? 0
}

export async function listMentions(
  ctx: RequestCtx,
  query: MentionListQuery
): Promise<{ items: Mention[]; total: number; unreadCount: number }> {
  await requireWorkspaceMember(ctx)
  const n = messagingMentions
  const m = messagingMessages
  const mine = and(eq(n.tenantId, ctx.tenantId), eq(n.userId, ctx.userId))
  const { limit, offset } = pageWindow(query)
  const [found, totals] = await Promise.all([
    ctx.db
      .select({
        message: m,
        author: { id: users.id, name: users.name, avatarUrl: users.avatarUrl },
        authorIs,
        app: appColumns,
        channel: messagingChannels,
        viaChannel: n.viaChannel,
        readAt: n.readAt,
      })
      .from(n)
      .innerJoin(messagingChannelMembers, present)
      .innerJoin(
        m,
        and(eq(m.tenantId, n.tenantId), eq(m.channelId, n.channelId), eq(m.id, n.messageId))
      )
      .innerJoin(messagingChannels, ofMention)
      .leftJoin(users, eq(users.id, m.authorUserId))
      .leftJoin(messagingApps, appOfMessage)
      // The message is in hand here: its author is asked about without reading it again.
      .where(
        and(
          mine,
          readsChannel(ctx),
          not(hasBlocked(ctx.db, ctx.tenantId, n.userId, m.authorUserId))
        )
      )
      .orderBy(desc(n.createdAt), desc(n.messageId))
      .limit(limit)
      .offset(offset),
    ctx.db
      .select({
        total: count(),
        unread: sql<number>`(count(*) filter (where ${n.readAt} is null))::int`,
      })
      .from(n)
      .innerJoin(messagingChannelMembers, present)
      .innerJoin(messagingChannels, ofMention)
      .where(and(mine, readsChannel(ctx), mentionNotBlocked(ctx.db, ctx.tenantId, ctx.userId))),
  ])
  const [messages, places] = await Promise.all([
    toMessages(ctx.db, ctx, found),
    placesOf(
      ctx,
      found.map(row => row.channel)
    ),
  ])
  return {
    items: found.flatMap((row, i) => {
      const channel = places.get(row.message.channelId)
      const message = messages[i]
      return channel && message
        ? [{ channel, message, viaChannel: row.viaChannel, unread: row.readAt === null }]
        : []
    }),
    total: totals[0]?.total ?? 0,
    unreadCount: totals[0]?.unread ?? 0,
  }
}
