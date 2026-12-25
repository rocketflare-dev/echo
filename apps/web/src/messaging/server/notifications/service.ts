/**
 * A person's own notification settings and browsers in one workspace. Every query names the caller,
 * so nobody's can be read, moved or removed by anyone else.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import type { Channel } from '@rocketflare/shared/channels/index'
import type {
  NotificationSettings,
  NotifyLevel,
  RegisterDevice,
  RemoveDevice,
  UpdateNotificationSettings,
} from '@rocketflare/shared/notifications/index'
import { and, eq } from 'drizzle-orm'
import {
  messagingChannelMembers,
  messagingNotificationSettings,
  messagingPushDevices,
} from '../../db/schema'
import { joinedChannel, requireWorkspaceMember } from '../access'
import { channelView } from '../channels/service'
import { nudgeOwnChannels } from '../nudges'
import { ownMembership } from '../store'
import { pushKey } from './key'

const ownSettings = (tenantId: string, ctx: RequestCtx) =>
  and(
    eq(messagingNotificationSettings.tenantId, tenantId),
    eq(messagingNotificationSettings.userId, ctx.userId)
  )

export async function readSettings(ctx: RequestCtx): Promise<NotificationSettings> {
  await requireWorkspaceMember(ctx)
  const [row] = await ctx.db
    .select()
    .from(messagingNotificationSettings)
    .where(ownSettings(ctx.tenantId, ctx))
  const { quietStart: start, quietEnd: end, quietTimeZone: timeZone } = row ?? {}
  return {
    quietHours: start && end && timeZone ? { start, end, timeZone } : null,
    publicKey: pushKey(ctx.config)?.publicKey ?? null,
  }
}

export async function updateSettings(
  ctx: RequestCtx,
  { quietHours }: UpdateNotificationSettings
): Promise<NotificationSettings> {
  await requireWorkspaceMember(ctx)
  const set = {
    quietStart: quietHours?.start ?? null,
    quietEnd: quietHours?.end ?? null,
    quietTimeZone: quietHours?.timeZone ?? null,
  }
  await ctx.db
    .insert(messagingNotificationSettings)
    .values({ tenantId: ctx.tenantId, userId: ctx.userId, ...set })
    .onConflictDoUpdate({
      target: [messagingNotificationSettings.tenantId, messagingNotificationSettings.userId],
      set: { ...set, updatedAt: new Date() },
    })
  return { quietHours, publicKey: pushKey(ctx.config)?.publicKey ?? null }
}

/** A browser already there becomes the caller's: whoever is signed in on it now. */
export async function registerDevice(ctx: RequestCtx, { endpoint, keys }: RegisterDevice) {
  await requireWorkspaceMember(ctx)
  const d = messagingPushDevices
  const set = { userId: ctx.userId, ...keys, lastSeenAt: new Date() }
  await ctx.db
    .insert(d)
    .values({ tenantId: ctx.tenantId, endpoint, ...set })
    .onConflictDoUpdate({
      target: [d.tenantId, d.endpoint],
      set: { ...set, updatedAt: new Date() },
    })
}

export async function removeDevice(ctx: RequestCtx, { endpoint }: RemoveDevice) {
  await requireWorkspaceMember(ctx)
  const d = messagingPushDevices
  await ctx.db
    .delete(d)
    .where(and(eq(d.tenantId, ctx.tenantId), eq(d.userId, ctx.userId), eq(d.endpoint, endpoint)))
}

export async function setChannelNotify(ctx: RequestCtx, level: NotifyLevel): Promise<Channel> {
  const channelId = ctx.uuid('id')
  const { channel } = await joinedChannel(ctx, channelId)
  const [membership] = await ctx.db
    .update(messagingChannelMembers)
    .set({ notify: level })
    .where(ownMembership(ctx.tenantId, ctx, channelId))
    .returning()
  if (!membership) ctx.forbidden('Join this channel first', 'not_in_channel')
  nudgeOwnChannels(ctx)
  return channelView(ctx, channel, membership)
}
