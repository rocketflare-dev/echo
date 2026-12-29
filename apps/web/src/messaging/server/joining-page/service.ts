/**
 * A community channel's page for someone signed in (`@rocketflare/shared/joining-page`): how they stand to it, and
 * joining. Found in the caller's workspace alone; the rules of who gets in are `../community/enter.ts`.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { updateMyProfile } from '@rocketflare/kit-sdk/identity'
import { isGuestRole } from '@rocketflare/shared/guests/index'
import {
  type JoinCommunity,
  type JoinedCommunity,
  type JoiningStanding,
  joiningPagePath,
  slugOfPath,
} from '@rocketflare/shared/joining-page/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingChannelMembers,
  messagingChannels,
} from '../../db/schema'
import { enterCommunity, standingIn } from '../community/enter'

async function channelAt(ctx: RequestCtx, address: string): Promise<MessagingChannelRow> {
  ctx.guard('read', MESSAGING_CHANNEL_SUBJECT)
  const slug = slugOfPath(joiningPagePath(address))
  const c = messagingChannels
  const [channel] = slug
    ? await ctx.db
        .select()
        .from(c)
        .where(
          and(eq(c.tenantId, ctx.tenantId), eq(c.communitySlug, slug), eq(c.isCommunity, true))
        )
    : []
  return channel ?? ctx.notFound('Page not found')
}

/** A guest who has joined no channel yet: nobody has asked them what to call them. */
async function isNew(ctx: RequestCtx): Promise<boolean> {
  if (!isGuestRole(ctx.role)) return false
  const m = messagingChannelMembers
  const [joined] = await ctx.db
    .select({ channelId: m.channelId })
    .from(m)
    .where(and(eq(m.tenantId, ctx.tenantId), eq(m.userId, ctx.userId)))
    .limit(1)
  return !joined
}

export async function pageStanding(ctx: RequestCtx, address: string): Promise<JoiningStanding> {
  const channel = await channelAt(ctx, address)
  const [standing, askName] = await Promise.all([standingIn(ctx, channel), isNew(ctx)])
  return { channelId: channel.id, standing, askName }
}

export async function joinFromPage(
  ctx: RequestCtx,
  address: string,
  { name }: JoinCommunity
): Promise<JoinedCommunity> {
  const channel = await channelAt(ctx, address)
  // Saved before they are in, so nobody in the channel is shown the name made from their address.
  if (name && (await isNew(ctx)) && (await standingIn(ctx, channel)) === 'may_join') {
    const auth = { user: ctx.user, tenantId: ctx.tenantId }
    await updateMyProfile({ db: ctx.db, auth }, { name })
  }
  await enterCommunity(ctx, channel)
  return { channelId: channel.id }
}
