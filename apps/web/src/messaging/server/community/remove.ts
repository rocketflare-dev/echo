/**
 * Any member in a public or community channel takes a guest out of it. From a community channel it is for good: the bar is
 * written in the transaction that takes them out, under the channel's lock, so they cannot join again between the two.
 * Into a public one a guest comes only by being invited or added, so there is nothing to bar.
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { and, eq } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingChannelBars,
  messagingChannelMembers,
  messagingChannels,
} from '../../db/schema'
import { removeFromChannel } from '../access-group'
import { waitingFor } from '../channels/admit'
import { forgetNoticedFor } from '../noticing/note'
import { nudgeHome } from '../noticing/nudge'
import { nudgeGuestsPresent, nudgeMembership, nudgeMentioned } from '../nudges'
import { ownMembership } from '../store'

/** The caller is in the channel and no guest: `removeMember` has asked. */
export async function removeGuest(
  ctx: RequestCtx,
  channel: MessagingChannelRow,
  userId: string
): Promise<void> {
  const waiting = await waitingFor(ctx, channel.id, [userId])
  const forgot = await transaction(ctx.db, async tx => {
    await tx
      .select({ id: messagingChannels.id })
      .from(messagingChannels)
      .where(
        and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channel.id))
      )
      .for('no key update')
    // Asked again under the lock: the caller may have been made to leave.
    const [mine] = await tx
      .select({ userId: messagingChannelMembers.userId })
      .from(messagingChannelMembers)
      .where(ownMembership(ctx.tenantId, ctx, channel.id))
    if (!mine) ctx.notFound('Channel not found')
    const [target] = await tx
      .select({ role: tenantUsers.role })
      .from(messagingChannelMembers)
      .innerJoin(
        tenantUsers,
        and(
          eq(tenantUsers.tenantId, messagingChannelMembers.tenantId),
          eq(tenantUsers.userId, messagingChannelMembers.userId)
        )
      )
      .where(
        and(
          eq(messagingChannelMembers.tenantId, ctx.tenantId),
          eq(messagingChannelMembers.channelId, channel.id),
          eq(messagingChannelMembers.userId, userId)
        )
      )
    if (!target) ctx.notFound('Not in this channel')
    if (target.role !== GUEST_ROLE)
      ctx.forbidden('You cannot remove people from this channel', 'cannot_remove_members')
    if (channel.isCommunity)
      await tx
        .insert(messagingChannelBars)
        .values({
          tenantId: ctx.tenantId,
          channelId: channel.id,
          userId,
          removedByUserId: ctx.userId,
        })
        .onConflictDoUpdate({
          target: [
            messagingChannelBars.tenantId,
            messagingChannelBars.channelId,
            messagingChannelBars.userId,
          ],
          set: { removedByUserId: ctx.userId, createdAt: new Date() },
        })
    await removeFromChannel(tx, ctx.tenantId, channel.id, userId)
    return forgetNoticedFor(tx, ctx.tenantId, channel.id, userId)
  })
  if (forgot) nudgeHome(ctx, [userId])
  await nudgeMembership(ctx, channel, [userId], { areGuests: true })
  nudgeGuestsPresent(ctx, channel)
  nudgeMentioned(ctx, waiting)
}
