/** A thread's page, and how far the caller has read it. */
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import type { MessagePageQuery } from '@rocketflare/shared/messages/index'
import type { ThreadPage } from '@rocketflare/shared/threads/index'
import { and, eq, lt } from 'drizzle-orm'
import { messagingMessages, messagingThreadMembers } from '../../db/schema'
import { checkedBeside, joinedChannel, readableChannel } from '../access'
import { toMessages } from '../extras'
import { readMentions } from '../mentions/write'
import { nudgeMentioned, nudgeThreadRead } from '../nudges'
import { cutPage, findRoot } from '../store'

export async function readThread(
  ctx: PersonCtx,
  channelId: string,
  rootId: string,
  query: MessagePageQuery
): Promise<ThreadPage> {
  // Its `lastRev` is read before the messages, so asking from it misses nothing.
  const { channel } = await readableChannel(ctx, channelId)
  const [root, page] = await checkedBeside(
    findRoot(ctx.db, ctx, channelId, rootId),
    cutPage(ctx, channelId, eq(messagingMessages.rootId, rootId), query)
  )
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
    .returning({ rootId: t.rootId })
  if (moved.length) nudgeThreadRead(ctx, { channelId, rootId: root.id, seq })
  if (await readMentions(ctx, channelId, root.id, seq)) nudgeMentioned(ctx, [ctx.userId])
}
