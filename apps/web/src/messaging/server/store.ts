/**
 * What every write and read of messages shares: the channel lock, the channel's counters, a message
 * with its author, and a page cut by `seq`.
 */
import { rows } from '@rocketflare/kit-sdk/db'
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import type { MessagePageQuery } from '@rocketflare/shared/messages/index'
import { and, asc, desc, eq, gt, gte, lt, lte, type SQL, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingChannelMembers,
  messagingChannels,
  messagingMessages,
} from '../db/schema'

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
export async function findMessage(db: Db, ctx: PersonCtx, channelId: string, id: string) {
  const [found] = await selectMessages(
    db,
    ctx.tenantId,
    and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, id))
  )
  if (!found) ctx.notFound('Message not found')
  return found
}

/** As `findMessage`, for the original of a thread: a reply has none of its own. */
export async function findRoot(db: Db, ctx: PersonCtx, channelId: string, id: string) {
  const found = await findMessage(db, ctx, channelId, id)
  if (found.message.rootId) ctx.conflict('A reply has no thread of its own', 'not_a_thread')
  return found
}

/** The caller's role in this workspace: a platform admin has no membership, so no say. */
export async function workspaceRole(db: Db, ctx: PersonCtx): Promise<string | undefined> {
  const [person] = await db
    .select({ role: tenantUsers.role })
    .from(tenantUsers)
    .where(and(eq(tenantUsers.tenantId, ctx.tenantId), eq(tenantUsers.userId, ctx.userId)))
  return person?.role
}

/** The caller is a guest here: asked in the statement that holds the channel, for no round trip more. */
const callerIsGuest = (ctx: PersonCtx) =>
  sql<boolean>`exists (select 1 from tenant_users g where g.tenant_id = ${ctx.tenantId}::uuid
    and g.user_id = ${ctx.userId}::uuid and g.role = ${GUEST_ROLE})`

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
      guest: callerIsGuest(ctx),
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
  const { guest, ...found } = channel
  if (found.kind === 'public' ? guest : !member) ctx.notFound('Channel not found')
  return { ...found, isMember: Boolean(member) }
}

/**
 * `lockChannel` and `takeNext` in one round trip, for a send: everyone else writing in the channel waits
 * from here to the commit. Refusing afterwards gives the numbers back. `send`: the caller has read their own message too.
 *
 * The channel first, then the caller's row, as every writer locks them. A row whose removal commits
 * while this waits is passed over, so someone removed meanwhile is not in the channel.
 */
export async function lockAndTake(
  tx: Db,
  ctx: PersonCtx,
  channelId: string,
  what: 'send' | 'change'
) {
  const [taken] = rows<{
    kind: MessagingChannelRow['kind']
    createdByUserId: string | null
    dmKey: string | null
    seq: string
    rev: string
    isMember: boolean
    unreadFacts: number | null
    isGuest: boolean
  }>(
    await tx.execute(sql`
      with c as (
        update messaging_channels
        set last_rev = last_rev + 1, last_seq = last_seq + ${what === 'send' ? 1 : 0}::int
        where tenant_id = ${ctx.tenantId}::uuid and id = ${channelId}::uuid
        returning kind, created_by_user_id, dm_key, last_seq, last_rev
      ), m as (
        ${
          what === 'send'
            ? sql`update messaging_channel_members p set last_read_seq = c.last_seq from c`
            : sql`select p.user_id from messaging_channel_members p, c`
        }
        where p.tenant_id = ${ctx.tenantId}::uuid and p.channel_id = ${channelId}::uuid
          and p.user_id = ${ctx.userId}::uuid
        ${what === 'send' ? sql`returning p.user_id` : sql`for no key update of p`}
      ), f as (
        ${what === 'send' ? countUnread(ctx.tenantId, channelId) : sql`select null::int as unread`}
      )
      select c.kind, c.created_by_user_id as "createdByUserId", c.dm_key as "dmKey", c.last_seq as seq,
        c.last_rev as rev, m.user_id is not null as "isMember",
        f.unread as "unreadFacts",
        case when c.kind = 'public' then ${callerIsGuest(ctx)} else false end as "isGuest"
      from c left join m on true left join f on true`)
  )
  if (!taken || (taken.kind === 'public' ? taken.isGuest : !taken.isMember))
    ctx.notFound('Channel not found')
  if (!taken.isMember) ctx.forbidden('Join this channel first', 'not_in_channel')
  return {
    channel: {
      id: channelId,
      kind: taken.kind,
      createdByUserId: taken.createdByUserId,
      dmKey: taken.dmKey,
    },
    seq: Number(taken.seq),
    rev: Number(taken.rev),
    /** Of a public channel, outside threads: how many messages no facts were read from (`facts/note.ts`). */
    unreadFacts: taken.unreadFacts,
  }
}

/**
 * Counts the message being sent as one to read facts from, in the statement that holds the channel anyway.
 * What was said before there was a row is never read by itself.
 */
const countUnread = (tenantId: string, channelId: string) => sql`
  insert into messaging_fact_reading as r (tenant_id, channel_id, place_id, read_seq, unread)
  select ${tenantId}::uuid, ${channelId}::uuid, ${channelId}::uuid, c.last_seq - 1, 1
  from c where c.kind = 'public'
  on conflict (tenant_id, channel_id, place_id)
    do update set unread = r.unread + 1, last_message_at = now()
  returning r.unread`

/** The channel's next `rev`. */
export async function takeNext(tx: Db, ctx: PersonCtx, channelId: string) {
  const [next] = await tx
    .update(messagingChannels)
    .set({ lastRev: sql`${messagingChannels.lastRev} + 1` })
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channelId)))
    .returning({ rev: messagingChannels.lastRev })
  if (!next) ctx.notFound('Channel not found')
  return next
}

/**
 * One page of `scope` (the channel's own messages, or one thread's), cut by `seq`: each side reads
 * `limit + 1` rows of the index at most.
 */
export async function cutPage(
  ctx: PersonCtx,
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
