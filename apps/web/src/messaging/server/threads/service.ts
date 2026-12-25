/** A thread's page, how far the caller has read it, and the threads they are in. */
import { pageWindow, type RequestCtx } from '@rocketflare/kit-sdk/http'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import type { MessagePageQuery } from '@rocketflare/shared/messages/index'
import type { ThreadListItem, ThreadListQuery, ThreadPage } from '@rocketflare/shared/threads/index'
import { and, count, desc, eq, gt, lt, sql } from 'drizzle-orm'
import {
  messagingChannelMembers,
  messagingChannels,
  messagingMessages,
  messagingThreadMembers,
} from '../../db/schema'
import { joinedChannel, readableChannel, requireWorkspaceMember } from '../access'
import { echoDmKey } from '../echo/conversation'
import { toMessages } from '../extras'
import { readMentions } from '../mentions/write'
import { nudgeMentioned, nudgeThreadsOf } from '../nudges'
import { placesOf } from '../places'
import { cutPage, findRoot } from '../store'

export async function readThread(ctx: RequestCtx, query: MessagePageQuery): Promise<ThreadPage> {
  const channelId = ctx.uuid('id')
  // Its `lastRev` is read before the messages, so asking from it misses nothing.
  const { channel } = await readableChannel(ctx, channelId)
  const root = await findRoot(ctx.db, ctx, channelId, ctx.uuid('messageId'))
  const page = await cutPage(ctx, channelId, eq(messagingMessages.rootId, root.message.id), query)
  const [first, ...items] = await toMessages(ctx.db, ctx, [root, ...page.found])
  if (!first) ctx.notFound('Message not found')
  return {
    root: first,
    items,
    hasOlder: page.hasOlder,
    hasNewer: page.hasNewer,
    rev: channel.lastRev,
  }
}

/** Forward only, and never past the newest reply. Not being in the thread does not join it. */
export async function markThreadRead(ctx: RequestCtx, upTo: number): Promise<void> {
  const channelId = ctx.uuid('id')
  await joinedChannel(ctx, channelId)
  const { message: root } = await findRoot(ctx.db, ctx, channelId, ctx.uuid('messageId'))
  const seq = Math.min(upTo, root.lastReplySeq)
  const t = messagingThreadMembers
  const moved = await ctx.db
    .update(t)
    .set({ lastReadSeq: seq })
    .where(
      and(
        eq(t.tenantId, ctx.tenantId),
        eq(t.rootId, root.id),
        eq(t.userId, ctx.userId),
        lt(t.lastReadSeq, seq)
      )
    )
    .returning({ userId: t.userId })
  if (moved.length) nudgeThreadsOf(ctx, [ctx.userId])
  if (await readMentions(ctx, channelId, root.id, seq)) nudgeMentioned(ctx, [ctx.userId])
}

export async function listThreads(
  ctx: RequestCtx,
  query: ThreadListQuery
): Promise<{ items: ThreadListItem[]; total: number }> {
  await requireWorkspaceMember(ctx)
  const t = messagingThreadMembers
  const m = messagingMessages
  const present = and(
    eq(messagingChannelMembers.tenantId, t.tenantId),
    eq(messagingChannelMembers.channelId, t.channelId),
    eq(messagingChannelMembers.userId, t.userId)
  )
  const root = and(eq(m.tenantId, t.tenantId), eq(m.channelId, t.channelId), eq(m.id, t.rootId))
  const itsChannel = and(
    eq(messagingChannels.tenantId, t.tenantId),
    eq(messagingChannels.id, t.channelId)
  )
  // The threads of a conversation with Echo are read there, and are not listed. Only the caller’s
  // own holds any of theirs, looked up once rather than joined to every thread.
  const withEcho = ctx.db
    .select({ id: messagingChannels.id })
    .from(messagingChannels)
    .where(
      and(
        eq(messagingChannels.tenantId, ctx.tenantId),
        eq(messagingChannels.dmKey, echoDmKey(ctx.userId))
      )
    )
  const mine = and(
    eq(t.tenantId, ctx.tenantId),
    eq(t.userId, ctx.userId),
    gt(m.lastReplySeq, 0),
    sql`${t.channelId} is distinct from ${withEcho}`
  )
  const { limit, offset } = pageWindow(query)
  const [found, totals] = await Promise.all([
    ctx.db
      .select({
        message: m,
        author: { id: users.id, name: users.name, avatarUrl: users.avatarUrl },
        channel: messagingChannels,
      })
      .from(t)
      .innerJoin(messagingChannelMembers, present)
      .innerJoin(m, root)
      .innerJoin(messagingChannels, itsChannel)
      .leftJoin(users, eq(users.id, m.authorUserId))
      .where(mine)
      .orderBy(desc(sql`${t.lastReadSeq} < ${m.lastReplySeq}`), desc(m.lastReplyAt), desc(m.id))
      .limit(limit)
      .offset(offset),
    ctx.db
      .select({ total: count() })
      .from(t)
      .innerJoin(messagingChannelMembers, present)
      .innerJoin(m, root)
      .where(mine),
  ])
  const [messages, places] = await Promise.all([
    toMessages(ctx.db, ctx, found),
    placesOf(
      ctx,
      found.map(row => row.channel)
    ),
  ])
  return {
    items: messages.flatMap(message => {
      const channel = places.get(message.channelId)
      return channel ? [{ channel, root: message }] : []
    }),
    total: totals[0]?.total ?? 0,
  }
}
