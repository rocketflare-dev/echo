/** Who is in a thread. Only people in the channel ever get a row, and leaving it removes theirs. */
import { rows } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { and, eq, sql } from 'drizzle-orm'
import {
  type MessagingMessageRow,
  messagingChannelMembers,
  messagingMentions,
  messagingThreadMembers,
} from '../../db/schema'
import type { Db } from '../store'

const list = (ids: string[]) =>
  sql.join(
    ids.map(id => sql`${id}`),
    sql`, `
  )

/** An existing row is left as it is, so nobody's reading goes back. Answers who is new. */
export async function addThreadMembers(
  tx: Db,
  ctx: RequestCtx,
  channelId: string,
  rootId: string,
  userIds: string[],
  lastReadSeq: number
): Promise<string[]> {
  if (!userIds.length) return []
  const added = rows<{ user_id: string }>(
    await tx.execute(sql`
      insert into messaging_thread_members
        (tenant_id, channel_id, root_id, user_id, last_read_seq)
      select p.tenant_id, p.channel_id, ${rootId}::uuid, p.user_id, ${lastReadSeq}::bigint
      from ${messagingChannelMembers} p
      where p.tenant_id = ${ctx.tenantId} and p.channel_id = ${channelId}
        and p.user_id in (${list(userIds)})
      -- Someone leaving at this moment is passed over, not a failed foreign key.
      for key share
      on conflict do nothing
      returning user_id`)
  )
  return added.map(row => row.user_id)
}

/** The caller replied at `seq`. The first reply also brings in the original's people, unread. */
export async function joinAsReplier(
  tx: Db,
  ctx: RequestCtx,
  root: MessagingMessageRow,
  seq: number
): Promise<void> {
  const t = messagingThreadMembers
  await tx
    .insert(t)
    .values({
      tenantId: ctx.tenantId,
      channelId: root.channelId,
      rootId: root.id,
      userId: ctx.userId,
      lastReadSeq: seq,
    })
    .onConflictDoUpdate({
      target: [t.tenantId, t.rootId, t.userId],
      set: { lastReadSeq: sql`greatest(${t.lastReadSeq}, ${seq}::bigint)` },
    })
  if (seq !== 1) return
  const m = messagingMentions
  const named = await tx
    .select({ userId: m.userId })
    .from(m)
    .where(and(eq(m.tenantId, ctx.tenantId), eq(m.messageId, root.id), eq(m.viaChannel, false)))
  const original = [
    ...(root.authorUserId ? [root.authorUserId] : []),
    ...named.map(row => row.userId),
  ]
  await addThreadMembers(tx, ctx, root.channelId, root.id, original, 0)
}

/** People just added to the channel join the threads where they were named while outside it. */
export async function joinWaitingThreads(
  tx: Db,
  ctx: RequestCtx,
  channelId: string,
  userIds: string[]
): Promise<string[]> {
  if (!userIds.length) return []
  const added = rows<{ user_id: string }>(
    await tx.execute(sql`
      insert into messaging_thread_members
        (tenant_id, channel_id, root_id, user_id, last_read_seq)
      select n.tenant_id, n.channel_id, r.id, n.user_id,
        case when bool_or(n.root_id is null) then 0 else min(n.seq) - 1 end
      from messaging_mentions n
      join messaging_messages r on r.tenant_id = n.tenant_id and r.channel_id = n.channel_id
        and r.id = coalesce(n.root_id, n.message_id)
      where n.tenant_id = ${ctx.tenantId} and n.channel_id = ${channelId}
        and not n.via_channel and r.last_reply_seq > 0 and n.user_id in (${list(userIds)})
      group by n.tenant_id, n.channel_id, r.id, n.user_id
      on conflict do nothing
      returning user_id`)
  )
  return [...new Set(added.map(row => row.user_id))]
}
