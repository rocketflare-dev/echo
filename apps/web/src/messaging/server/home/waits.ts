/**
 * Which messages wait for someone, and telling open Homes that one came or went. Apart from `./waiting`, which reads
 * them, so that whatever writes a message may import it.
 */
import { nudgeUsers, realtimeEvent } from '@rocketflare/kit-sdk/events'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { MESSAGING_HOME_ENTITY } from '@rocketflare/shared/home/index'
import { and, eq, inArray } from 'drizzle-orm'
import { cardWaits, messagingChannelMembers, messagingMessages } from '../../db/schema'
import { belongsToWorkspace } from '../access'
import { isNoGuest } from '../guests/rules'
import type { Nudger } from '../nudges'

const m = messagingMessages
const cm = messagingChannelMembers

/** The Homes of everyone in these channels. After the commit. A guest has none, and is told nothing. */
export async function nudgeWaitingIn(ctx: Nudger, channelIds: string[]): Promise<void> {
  if (!channelIds.length) return
  const people = await ctx.db
    .selectDistinct({ userId: cm.userId })
    .from(cm)
    .innerJoin(
      tenantUsers,
      and(
        eq(tenantUsers.tenantId, cm.tenantId),
        eq(tenantUsers.userId, cm.userId),
        belongsToWorkspace,
        isNoGuest
      )
    )
    .where(and(eq(cm.tenantId, ctx.tenantId), inArray(cm.channelId, channelIds)))
  if (people.length)
    nudgeUsers(
      ctx.realtime,
      people.map(one => one.userId),
      realtimeEvent('entity.changed', ctx.tenantId, { entity: MESSAGING_HOME_ENTITY })
    )
}

/** An app was revoked, or put in or out of `channelId`: its cards come and go with it. */
export async function nudgeWaitingOf(
  ctx: Nudger,
  appId: string,
  channelId?: string
): Promise<void> {
  const found = await ctx.db
    .selectDistinct({ channelId: m.channelId })
    .from(m)
    .where(
      and(
        eq(m.tenantId, ctx.tenantId),
        eq(m.appId, appId),
        channelId ? eq(m.channelId, channelId) : undefined,
        cardWaits(m.card)
      )
    )
  await nudgeWaitingIn(
    ctx,
    found.map(one => one.channelId)
  )
}
