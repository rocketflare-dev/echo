/**
 * What every write and read of messages shares: the channel lock, the channel's counters, a message
 * with its author, and a page cut by `seq`.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import type { MessagePageQuery } from '@rocketflare/shared/messages/index'
import { and, asc, desc, eq, gt, gte, lt, lte, type SQL, sql } from 'drizzle-orm'
import { messagingChannelMembers, messagingChannels, messagingMessages } from '../db/schema'

export type Db = RequestCtx['db']

export const inChannel = (tenantId: string, channelId: string) =>
  and(eq(messagingMessages.tenantId, tenantId), eq(messagingMessages.channelId, channelId))

export const ownMembership = (tenantId: string, ctx: RequestCtx, channelId: string) =>
  and(
    eq(messagingChannelMembers.tenantId, tenantId),
    eq(messagingChannelMembers.channelId, channelId),
    eq(messagingChannelMembers.userId, ctx.userId)
  )

/** Messages with their authors, in one query. */
export function selectMessages(db: Db, tenantId: string, where: SQL | undefined) {
  return db
    .select({
      message: messagingMessages,
      author: { id: users.id, name: users.name, avatarUrl: users.avatarUrl },
    })
    .from(messagingMessages)
    .leftJoin(users, eq(users.id, messagingMessages.authorUserId))
    .where(and(eq(messagingMessages.tenantId, tenantId), where))
}

export type Found = Awaited<ReturnType<typeof selectMessages>>[number]

/** A message of this channel, else 404. */
export async function findMessage(db: Db, ctx: RequestCtx, channelId: string, id: string) {
  const [found] = await selectMessages(
    db,
    ctx.tenantId,
    and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, id))
  )
  if (!found) ctx.notFound('Message not found')
  return found
}

/** As `findMessage`, for the original of a thread: a reply has none of its own. */
export async function findRoot(db: Db, ctx: RequestCtx, channelId: string, id: string) {
  const found = await findMessage(db, ctx, channelId, id)
  if (found.message.rootId) ctx.conflict('A reply has no thread of its own', 'not_a_thread')
  return found
}

/** The caller's role in this workspace: a platform admin has no membership, so no say. */
export async function workspaceRole(db: Db, ctx: RequestCtx): Promise<string | undefined> {
  const [person] = await db
    .select({ role: tenantUsers.role })
    .from(tenantUsers)
    .where(and(eq(tenantUsers.tenantId, ctx.tenantId), eq(tenantUsers.userId, ctx.userId)))
  return person?.role
}

/**
 * Lock the channel until the transaction ends, then read the caller's place in it (locked too, so a
 * removal waits). A private channel or direct message they have left is the 404 an absent one gives.
 */
export async function lockChannel(tx: Db, ctx: RequestCtx, channelId: string) {
  // `no key update`: a row that only refers to the channel is not held up.
  const [channel] = await tx
    .select({
      id: messagingChannels.id,
      kind: messagingChannels.kind,
      createdByUserId: messagingChannels.createdByUserId,
      dmKey: messagingChannels.dmKey,
    })
    .from(messagingChannels)
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channelId)))
    .for('no key update')
  if (!channel) ctx.notFound('Channel not found')
  const [member] = await tx
    .select({ userId: messagingChannelMembers.userId })
    .from(messagingChannelMembers)
    .where(ownMembership(ctx.tenantId, ctx, channelId))
    .for('no key update')
  if (!member && channel.kind !== 'public') ctx.notFound('Channel not found')
  return { ...channel, isMember: Boolean(member) }
}

/** The channel's next `rev`, and its next `seq` for a new message in the channel itself. */
export async function takeNext(
  tx: Db,
  ctx: RequestCtx,
  channelId: string,
  what: 'send' | 'change'
) {
  const [next] = await tx
    .update(messagingChannels)
    .set({
      lastRev: sql`${messagingChannels.lastRev} + 1`,
      ...(what === 'send' ? { lastSeq: sql`${messagingChannels.lastSeq} + 1` } : {}),
    })
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channelId)))
    .returning({ seq: messagingChannels.lastSeq, rev: messagingChannels.lastRev })
  if (!next) ctx.notFound('Channel not found')
  return next
}

/**
 * One page of `scope` (the channel's own messages, or one thread's), cut by `seq`: each side reads
 * `limit + 1` rows of the index at most.
 */
export async function cutPage(
  ctx: RequestCtx,
  channelId: string,
  scope: SQL,
  { before, after, around, limit }: MessagePageQuery
): Promise<{ found: Found[]; hasOlder: boolean; hasNewer: boolean }> {
  const seq = messagingMessages.seq

  /** Up to `count` messages going one way, oldest first, and whether there are more that way. */
  async function side(direction: 'older' | 'newer', bound: SQL | undefined, count: number) {
    const rows = await selectMessages(
      ctx.db,
      ctx.tenantId,
      and(inChannel(ctx.tenantId, channelId), scope, bound)
    )
      .orderBy(direction === 'older' ? desc(seq) : asc(seq))
      .limit(count + 1)
    const found = rows.slice(0, count)
    if (direction === 'older') found.reverse()
    return { found, more: rows.length > count }
  }
  /** Is there any message on the far side of the cursor? */
  const any = async (bound: SQL) => (await side('older', bound, 0)).more

  if (around !== undefined) {
    const half = Math.floor(limit / 2)
    const older = await side('older', lt(seq, around), half)
    const newer = await side('newer', gte(seq, around), limit - half)
    return { found: [...older.found, ...newer.found], hasOlder: older.more, hasNewer: newer.more }
  }
  if (after !== undefined) {
    const newer = await side('newer', gt(seq, after), limit)
    return { found: newer.found, hasOlder: await any(lte(seq, after)), hasNewer: newer.more }
  }
  const older = await side('older', before === undefined ? undefined : lt(seq, before), limit)
  const hasNewer = before === undefined ? false : await any(gte(seq, before))
  return { found: older.found, hasOlder: older.more, hasNewer }
}
