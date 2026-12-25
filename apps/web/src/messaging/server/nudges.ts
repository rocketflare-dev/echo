/**
 * Live updates: tell the right open tabs, and only them, to read again. Call after the transaction
 * commits. A private channel or direct message is never named to anyone outside it.
 */
import { nudgeUsers, realtimeEvent } from '@rocketflare/kit-sdk/events'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import {
  MESSAGING_CHANNELS_ENTITY,
  MESSAGING_MENTIONS_ENTITY,
  MESSAGING_THREADS_ENTITY,
  messagingChangesEntity,
} from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingChannelMembers,
  messagingThreadMembers,
} from '../db/schema'

/** What a nudge needs: a request has it, and so does the job that fills in Echo's reply. */
export type Nudger = Pick<RequestCtx, 'db' | 'tenantId' | 'realtime' | 'nudge'>

function nudgePeople(ctx: Nudger, userIds: string[], entity: string): void {
  if (userIds.length)
    nudgeUsers(ctx.realtime, userIds, realtimeEvent('entity.changed', ctx.tenantId, { entity }))
}

async function memberIds(ctx: Nudger, channelId: string): Promise<string[]> {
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

/**
 * Something with a new `rev`. `list`: a new message in the channel itself, which the channel list
 * must show too. A public channel's readers need not have joined it.
 */
export async function nudgeMessages(
  ctx: Nudger,
  channel: Pick<MessagingChannelRow, 'id' | 'kind'>,
  { list = false } = {}
): Promise<void> {
  const changes = messagingChangesEntity(channel.id)
  const people = list || channel.kind !== 'public' ? await memberIds(ctx, channel.id) : []
  if (channel.kind === 'public') ctx.nudge(changes)
  else nudgePeople(ctx, people, changes)
  if (list) nudgePeople(ctx, people, MESSAGING_CHANNELS_ENTITY)
}

/** A mention newly reaches these people, stops reaching them, or they have just read it. */
export function nudgeMentioned(ctx: RequestCtx, userIds: string[]): void {
  nudgePeople(ctx, userIds, MESSAGING_MENTIONS_ENTITY)
  nudgePeople(ctx, userIds, MESSAGING_CHANNELS_ENTITY)
}

export function nudgeThreadsOf(ctx: Nudger, userIds: string[]): void {
  nudgePeople(ctx, userIds, MESSAGING_THREADS_ENTITY)
}

/** Everyone in a thread: their Threads list shows it differently. */
export async function nudgeThread(ctx: Nudger, rootId: string): Promise<void> {
  const t = messagingThreadMembers
  const people = await ctx.db
    .select({ userId: t.userId })
    .from(t)
    .where(and(eq(t.tenantId, ctx.tenantId), eq(t.rootId, rootId)))
  nudgeThreadsOf(
    ctx,
    people.map(row => row.userId)
  )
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
