/** Telling open tabs that something was found, or went. It says where to look again and never what. */
import { nudgeUsers, realtimeEvent } from '@rocketflare/kit-sdk/events'
import { messagingDecisionsEntity } from '@rocketflare/shared/decisions/index'
import { MESSAGING_HOME_ENTITY } from '@rocketflare/shared/home/index'
import { MESSAGING_NOTICING_ENTITY } from '@rocketflare/shared/signals-reading/index'
import { and, eq } from 'drizzle-orm'
import { type MessagingChannelRow, messagingChannelMembers } from '../../db/schema'
import type { Nudger } from '../nudges'
import type { Gone } from './note'

const toPeople = (ctx: Nudger, userIds: string[], entity: string) => {
  if (userIds.length)
    nudgeUsers(ctx.realtime, userIds, realtimeEvent('entity.changed', ctx.tenantId, { entity }))
}

export const nudgeHome = (ctx: Nudger, userIds: string[]) =>
  toPeople(ctx, userIds, MESSAGING_HOME_ENTITY)

/** A person turned a switch of their own: their other tabs. */
export const nudgeOwnSwitches = (ctx: Nudger, userId: string) =>
  toPeople(ctx, [userId], MESSAGING_NOTICING_ENTITY)

/** Each person whose page changed, and the channel's readers if its decisions did. After the commit. */
export async function nudgeNoticed(
  ctx: Nudger,
  channel: Pick<MessagingChannelRow, 'id' | 'kind'>,
  { userIds, decisions }: Gone
): Promise<void> {
  nudgeHome(ctx, userIds)
  if (!decisions) return
  const entity = messagingDecisionsEntity(channel.id)
  if (channel.kind === 'public') return ctx.nudge(entity)
  const cm = messagingChannelMembers
  const people = await ctx.db
    .select({ userId: cm.userId })
    .from(cm)
    .where(and(eq(cm.tenantId, ctx.tenantId), eq(cm.channelId, channel.id)))
  toPeople(
    ctx,
    people.map(one => one.userId),
    entity
  )
}
