/** Putting people in a channel: every way in but a new channel's and Echo's own conversation ends here. */
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { COMMUNITY_FULL, COMMUNITY_MAX_PEOPLE } from '@rocketflare/shared/community/index'
import { and, count, eq, inArray } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingChannelMembers,
  messagingChannels,
  messagingMentions,
} from '../../db/schema'
import { joinAccessGroup } from '../access-group'
import type { Db } from '../store'
import { joinWaitingThreads } from '../threads/members'

export function memberRows(tenantId: string, channel: MessagingChannelRow, userIds: string[]) {
  return userIds.map(userId => ({
    tenantId,
    channelId: channel.id,
    userId,
    // What was said before they arrived is not unread.
    lastReadSeq: channel.lastSeq,
  }))
}

/**
 * Under the same lock a message is written with, so one naming them cannot slip between their arrival and
 * the threads they are owed.
 */
export async function admit(
  tx: Db,
  ctx: PersonCtx,
  channel: MessagingChannelRow,
  userIds: string[]
): Promise<string[]> {
  await tx
    .select({ id: messagingChannels.id })
    .from(messagingChannels)
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channel.id)))
    .for('no key update')
  const added = await tx
    .insert(messagingChannelMembers)
    .values(memberRows(ctx.tenantId, channel, userIds))
    .onConflictDoNothing()
    .returning({ userId: messagingChannelMembers.userId })
  const ids = added.map(row => row.userId)
  if (channel.isCommunity && ids.length) await refusePastLimit(tx, ctx, channel.id)
  await joinAccessGroup(tx, ctx.tenantId, channel, ids)
  await joinWaitingThreads(tx, ctx, channel.id, ids)
  return ids
}

/** Counted under the lock, after they are in: throwing undoes it. */
async function refusePastLimit(tx: Db, ctx: PersonCtx, channelId: string) {
  const m = messagingChannelMembers
  const [people] = await tx
    .select({ total: count() })
    .from(m)
    .where(and(eq(m.tenantId, ctx.tenantId), eq(m.channelId, channelId)))
  if ((people?.total ?? 0) > COMMUNITY_MAX_PEOPLE)
    ctx.conflict('This channel is full', COMMUNITY_FULL)
}

/** Which of these people have a mention in this channel: it appears or goes. */
export async function waitingFor(ctx: PersonCtx, channelId: string, userIds: string[]) {
  if (!userIds.length) return []
  const m = messagingMentions
  const found = await ctx.db
    .selectDistinct({ userId: m.userId })
    .from(m)
    .where(
      and(eq(m.tenantId, ctx.tenantId), eq(m.channelId, channelId), inArray(m.userId, userIds))
    )
  return found.map(row => row.userId)
}
