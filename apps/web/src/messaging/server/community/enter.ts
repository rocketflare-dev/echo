/**
 * Joining a community channel: the one way in, from its page and from Browse alike. A bar, the channel being
 * closed and its limit are all asked under the channel's lock, so two at once cannot pass the limit and a removal
 * cannot slip between the asking and the joining.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import {
  COMMUNITY_CLOSED,
  COMMUNITY_FULL,
  COMMUNITY_MAX_PEOPLE,
  COMMUNITY_REMOVED,
} from '@rocketflare/shared/community/index'
import { isGuestRole } from '@rocketflare/shared/guests/index'
import { and, count, eq } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingChannelBars,
  messagingChannelMembers,
  messagingChannels,
} from '../../db/schema'
import { requireWorkspaceMember } from '../access'
import { admit, waitingFor } from '../channels/admit'
import { nudgeArrived, nudgeMembership, nudgeMentioned } from '../nudges'
import type { Db } from '../store'
import { welcome } from './welcome'

export type Standing = 'in' | 'may_join' | 'removed' | 'closed' | 'full'

async function standing(
  db: Db,
  tenantId: string,
  userId: string,
  channel: Pick<MessagingChannelRow, 'id' | 'communityOpen'>,
  guest: boolean
): Promise<Standing> {
  const m = messagingChannelMembers
  const b = messagingChannelBars
  const inChannel = and(eq(m.tenantId, tenantId), eq(m.channelId, channel.id))
  const [mine] = await db
    .select({ userId: m.userId })
    .from(m)
    .where(and(inChannel, eq(m.userId, userId)))
  if (mine) return 'in'
  // A bar and a closed door hold guests alone: nobody keeps a colleague out.
  if (guest) {
    const [barred] = await db
      .select({ userId: b.userId })
      .from(b)
      .where(and(eq(b.tenantId, tenantId), eq(b.channelId, channel.id), eq(b.userId, userId)))
    if (barred) return 'removed'
    if (!channel.communityOpen) return 'closed'
  }
  const [people] = await db.select({ total: count() }).from(m).where(inChannel)
  return (people?.total ?? 0) >= COMMUNITY_MAX_PEOPLE ? 'full' : 'may_join'
}

/** How the caller stands to it now, for its page. */
export async function standingIn(ctx: RequestCtx, channel: MessagingChannelRow): Promise<Standing> {
  const { role } = await requireWorkspaceMember(ctx)
  return standing(ctx.db, ctx.tenantId, ctx.userId, channel, isGuestRole(role))
}

function refuse(ctx: RequestCtx, found: Standing): void {
  if (found === 'removed') ctx.forbidden('You were removed from this channel', COMMUNITY_REMOVED)
  if (found === 'closed') ctx.conflict('This channel is not taking new people', COMMUNITY_CLOSED)
  if (found === 'full') ctx.conflict('This channel is full', COMMUNITY_FULL)
}

/** Puts the caller in, and Echo welcomes a guest. Already in, nothing happens. */
export async function enterCommunity(ctx: RequestCtx, channel: MessagingChannelRow): Promise<void> {
  const { role } = await requireWorkspaceMember(ctx)
  const { added, welcomed } = await ctx.db.transaction(async tx => {
    const [locked] = await tx
      .select()
      .from(messagingChannels)
      .where(
        and(
          eq(messagingChannels.tenantId, ctx.tenantId),
          eq(messagingChannels.id, channel.id),
          eq(messagingChannels.isCommunity, true)
        )
      )
      .for('no key update')
    if (!locked) ctx.notFound('Channel not found')
    const found = await standing(tx, ctx.tenantId, ctx.userId, locked, isGuestRole(role))
    if (found === 'in') return { added: [], welcomed: null }
    refuse(ctx, found)
    const added = await admit(tx, ctx, locked, [ctx.userId])
    return {
      added,
      welcomed: added.length && isGuestRole(role) ? await welcome(tx, ctx, channel.id) : null,
    }
  })
  if (!added.length) return
  await nudgeMembership(ctx, channel)
  if (welcomed) await nudgeArrived(ctx, channel, { ...welcomed, authorId: ctx.userId })
  nudgeMentioned(ctx, await waitingFor(ctx, channel.id, added))
}
