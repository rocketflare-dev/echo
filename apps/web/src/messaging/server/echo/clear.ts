/**
 * Clearing a person's conversation with Echo: every message goes for good, and the conversation
 * stays. A reply still being written goes with them, so it has nothing to come back to.
 *
 * No row is left to tell an open tab, and no column says when it was cleared, so the channel's `rev`
 * says it: each clear takes it to the start of the next `CLEARED_REVS`, which no run of changes
 * reaches. A tab asking from an earlier one is told to start again (`reset`).
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import { and, eq, sql } from 'drizzle-orm'
import { assertEchoOn } from '../../../ask-echo/public'
import { messagingChannelMembers, messagingChannels, messagingMessages } from '../../db/schema'
import { requireWorkspaceMember } from '../access'
import { deleteBytes, removeSentFiles } from '../files/service'
import { refuseGuest } from '../guests/rules'
import { nudgeMessages } from '../nudges'
import { inChannel, ownMembership } from '../store'
import { echoDmKey } from './conversation'

const CLEARED_REVS = 1_000_000_000
/** Keys per job, well under a queue message's size. */
const KEYS_PER_JOB = 500

export const clearedBetween = (since: number, lastRev: number) =>
  Math.floor(since / CLEARED_REVS) < Math.floor(lastRev / CLEARED_REVS)

export async function clearEchoConversation(ctx: RequestCtx): Promise<void> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  await requireWorkspaceMember(ctx)
  refuseGuest(ctx, 'Guests cannot ask Echo')
  await assertEchoOn(ctx)

  const cleared = await transaction(ctx.db, async tx => {
    // Locked as a message is written, so a send or an answer is wholly before or after.
    const [channel] = await tx
      .select({
        id: messagingChannels.id,
        kind: messagingChannels.kind,
        isCommunity: messagingChannels.isCommunity,
      })
      .from(messagingChannels)
      .innerJoin(
        messagingChannelMembers,
        and(
          eq(messagingChannelMembers.tenantId, messagingChannels.tenantId),
          eq(messagingChannelMembers.channelId, messagingChannels.id),
          eq(messagingChannelMembers.userId, ctx.userId)
        )
      )
      .where(
        and(
          eq(messagingChannels.tenantId, ctx.tenantId),
          eq(messagingChannels.dmKey, echoDmKey(ctx.userId))
        )
      )
      .for('no key update', { of: messagingChannels })
    if (!channel) return null

    const keys = await removeSentFiles(tx, ctx, channel.id)
    // Replies, reactions, thread rows and file rows go with their messages.
    await tx.delete(messagingMessages).where(inChannel(ctx.tenantId, channel.id))
    const [now] = await tx
      .update(messagingChannels)
      .set({
        lastRev: sql`(${messagingChannels.lastRev} / ${sql.raw(String(CLEARED_REVS))} + 1) * ${sql.raw(String(CLEARED_REVS))}`,
      })
      .where(
        and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channel.id))
      )
      .returning({ lastSeq: messagingChannels.lastSeq })
    // Nothing is left unread.
    await tx
      .update(messagingChannelMembers)
      .set({ lastReadSeq: now?.lastSeq ?? 0 })
      .where(ownMembership(ctx.tenantId, ctx, channel.id))
    return { channel, keys }
  })
  if (!cleared) return

  for (let at = 0; at < cleared.keys.length; at += KEYS_PER_JOB)
    await deleteBytes(ctx, cleared.keys.slice(at, at + KEYS_PER_JOB))
  await nudgeMessages(ctx, cleared.channel, { list: true })
}
