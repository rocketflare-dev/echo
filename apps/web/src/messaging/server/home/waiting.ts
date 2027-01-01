/**
 * "Waiting for someone" on Home: the cards apps have marked `waiting`, in the channels the caller is in, until the app
 * settles them. No model reads one, so it needs no reading turned on, and nothing is kept of it for anybody.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { appPictureUrl } from '@rocketflare/shared/apps/index'
import { HOME_ITEMS_MAX, type Home } from '@rocketflare/shared/home/index'
import { and, asc, eq, isNull } from 'drizzle-orm'
import {
  cardWaits,
  messagingAppChannels,
  messagingApps,
  messagingChannelMembers,
  messagingChannels,
  messagingMessages,
} from '../../db/schema'
import { cardMayBeShown, shortened } from '../noticing/shown'
import { plainText } from '../search/text'

const m = messagingMessages
const c = messagingChannels
const cm = messagingChannelMembers
const a = messagingApps
const link = messagingAppChannels

export async function waitingForSomeone(ctx: RequestCtx): Promise<Home['waitingForSomeone']> {
  const found = await ctx.db
    .select({
      channelId: m.channelId,
      messageId: m.id,
      rootId: m.rootId,
      seq: m.seq,
      sentAt: m.createdAt,
      body: m.body,
      card: m.card,
      app: { id: a.id, name: a.name, pictureVersion: a.pictureVersion },
    })
    .from(cm)
    .innerJoin(m, and(eq(m.tenantId, cm.tenantId), eq(m.channelId, cm.channelId)))
    .innerJoin(c, and(eq(c.tenantId, m.tenantId), eq(c.id, m.channelId)))
    // Revoked, or taken out of the channel, the app could never settle it.
    .innerJoin(a, and(eq(a.tenantId, m.tenantId), eq(a.id, m.appId), isNull(a.revokedAt)))
    .innerJoin(
      link,
      and(eq(link.tenantId, m.tenantId), eq(link.appId, m.appId), eq(link.channelId, m.channelId))
    )
    .where(
      and(
        eq(cm.tenantId, ctx.tenantId),
        eq(cm.userId, ctx.userId),
        cardWaits(m.card),
        cardMayBeShown(ctx)
      )
    )
    .orderBy(asc(m.createdAt), asc(m.id))
    .limit(HOME_ITEMS_MAX + 1)
  const listed = found.slice(0, HOME_ITEMS_MAX)
  const asText = await plainText(
    ctx.db,
    ctx.tenantId,
    listed.flatMap(one => (one.card?.title ? [] : [one.body])),
    ctx,
    false
  )
  return {
    items: listed.map(({ body, card, app: { pictureVersion, ...app }, ...one }) => ({
      ...one,
      app: { ...app, pictureUrl: pictureVersion && appPictureUrl(app.id, pictureVersion) },
      source: card?.source?.name ?? null,
      title: card?.title ?? shortened(asText(body)),
    })),
    more: found.length > HOME_ITEMS_MAX,
  }
}
