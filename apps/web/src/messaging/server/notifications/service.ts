/**
 * A person's own notification settings and browsers in one workspace. Every query names the caller,
 * so nobody's can be read, moved or removed by anyone else.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import type {
  PhonePush,
  RegisterPhone,
  RemovePhone,
  TestPhone,
} from '@rocketflare/shared/android-push/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import { PUSH_TEST_JOB } from '@rocketflare/shared/messaging/index'
import type {
  NotificationSettings,
  NotifyLevel,
  RegisterDevice,
  RemoveDevice,
  TestDevice,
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
import { appleKey, fcmAccount, pushKey } from './key'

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
export const registerDevice = (ctx: RequestCtx, { endpoint, keys }: RegisterDevice) =>
  keepDevice(ctx, 'browser', endpoint, keys)

async function keepDevice(
  ctx: RequestCtx,
  kind: 'browser' | 'android' | 'ios',
  endpoint: string,
  keys: RegisterDevice['keys']
) {
  await requireWorkspaceMember(ctx)
  const d = messagingPushDevices
  const set = { userId: ctx.userId, kind, ...keys, lastSeenAt: new Date() }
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

/** The caller's own browser, by its address: anyone else's is the 404 an unknown one gives. */
export async function testDevice(ctx: RequestCtx, { endpoint, nonce }: TestDevice) {
  await requireWorkspaceMember(ctx)
  if (!pushKey(ctx.config)) ctx.notFound('This browser is not signed up')
  await queueTest(ctx, endpoint, nonce, 'This browser is not signed up')
}

async function queueTest(ctx: RequestCtx, endpoint: string, nonce: string, unknown: string) {
  const d = messagingPushDevices
  const [device] = await ctx.db
    .select({ id: d.id })
    .from(d)
    .where(and(eq(d.tenantId, ctx.tenantId), eq(d.userId, ctx.userId), eq(d.endpoint, endpoint)))
  if (!device) ctx.notFound(unknown)
  await ctx.enqueue({ type: PUSH_TEST_JOB, payload: { deviceId: device.id, nonce } })
}

export async function phonePush(ctx: RequestCtx): Promise<PhonePush> {
  await requireWorkspaceMember(ctx)
  return { enabled: fcmAccount(ctx.config) !== null, ios: appleKey(ctx.config) !== null }
}

/** A phone already there becomes the caller's, as a browser does. */
export const registerPhone = (ctx: RequestCtx, { token, keys, kind }: RegisterPhone) =>
  keepDevice(ctx, kind ?? 'android', token, keys)

export const removePhone = (ctx: RequestCtx, { token }: RemovePhone) =>
  removeDevice(ctx, { endpoint: token })

export async function testPhone(ctx: RequestCtx, { token, nonce }: TestPhone) {
  await requireWorkspaceMember(ctx)
  if (!fcmAccount(ctx.config) && !appleKey(ctx.config)) ctx.notFound('This phone is not signed up')
  await queueTest(ctx, token, nonce, 'This phone is not signed up')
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
