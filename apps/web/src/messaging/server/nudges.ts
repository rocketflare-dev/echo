/**
 * Live updates: tell the right open tabs, and only them, to read again. Call after the transaction
 * commits. A private channel or direct message is never named to anyone outside it.
 */
import { nudgeUsers, realtimeEvent } from '@rocketflare/kit-sdk/events'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import {
  MESSAGING_CHANNELS_ENTITY,
  messagingChangesEntity,
} from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { type MessagingChannelRow, messagingChannelMembers } from '../db/schema'

function nudgePeople(ctx: RequestCtx, userIds: string[], entity: string): void {
  if (userIds.length)
    nudgeUsers(ctx.realtime, userIds, realtimeEvent('entity.changed', ctx.tenantId, { entity }))
}

async function memberIds(ctx: RequestCtx, channelId: string): Promise<string[]> {
  const rows = await ctx.db
    .select({ userId: messagingChannelMembers.userId })
    .from(messagingChannelMembers)
    .where(
      and(
        eq(messagingChannelMembers.tenantId, ctx.tenantId),
        eq(messagingChannelMembers.channelId, channelId)
      )
    )
  return rows.map(row => row.userId)
}

/** A message was sent, edited or deleted. A public channel's readers need not have joined it. */
export async function nudgeMessages(ctx: RequestCtx, channel: MessagingChannelRow): Promise<void> {
  const people = await memberIds(ctx, channel.id)
  const changes = messagingChangesEntity(channel.id)
  if (channel.kind === 'public') ctx.nudge(changes)
  else nudgePeople(ctx, people, changes)
  nudgePeople(ctx, people, MESSAGING_CHANNELS_ENTITY)
}

/**
 * Who is in the channel changed. `alsoUserIds` are people no longer in it, whose tabs must close it.
 */
export async function nudgeMembership(
  ctx: RequestCtx,
  channel: MessagingChannelRow,
  alsoUserIds: string[] = []
): Promise<void> {
  const people = [...new Set([...(await memberIds(ctx, channel.id)), ...alsoUserIds])]
  nudgePeople(ctx, people, MESSAGING_CHANNELS_ENTITY)
  nudgePeople(ctx, people, messagingChangesEntity(channel.id))
}

/** The caller's own other tabs: they read a channel here. */
export function nudgeOwnChannels(ctx: RequestCtx): void {
  nudgePeople(ctx, [ctx.userId], MESSAGING_CHANNELS_ENTITY)
}
