/** Who may use `@channel`: the one answer for sending and for `canMentionChannel`. */
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { isGuestRole } from '@rocketflare/shared/guests/index'
import { CHANNEL_MENTION_OPEN_MAX } from '@rocketflare/shared/mentions/index'
import { and, eq, inArray, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingChannelMembers,
  messagingChannels,
} from '../../db/schema'
import { type Db, workspaceRole } from '../store'

type Asked = Pick<MessagingChannelRow, 'id' | 'kind' | 'createdByUserId' | 'isCommunity'>

/**
 * Of channels the caller is in, those where they may use it. Three queries at most for any number:
 * members are counted only where nothing else settles it, and no further than one past the limit.
 */
export async function mentionableChannels(
  db: Db,
  ctx: PersonCtx,
  channels: Asked[],
  /** The caller's own, where a check in this request has just read it. */
  known?: string
): Promise<Set<string>> {
  const allowed = new Set<string>()
  const unsettled: string[] = []
  for (const channel of channels) {
    // A direct message never has that many people.
    if (channel.kind === 'dm' || channel.createdByUserId === ctx.userId) allowed.add(channel.id)
    else unsettled.push(channel.id)
  }
  if (!unsettled.length) return allowed
  const role = known ?? (await workspaceRole(db, ctx))
  if (role === 'owner' || role === 'admin') return new Set(channels.map(channel => channel.id))
  const members = db
    .select({ one: sql`1`.as('one') })
    .from(messagingChannelMembers)
    .where(
      and(
        eq(messagingChannelMembers.tenantId, ctx.tenantId),
        // Written out: drizzle leaves the table off a column in a one-table query.
        sql`${messagingChannelMembers.channelId} = "messaging_channels"."id"`
      )
    )
    .limit(CHANNEL_MENTION_OPEN_MAX + 1)
  const counted = await db
    .select({
      id: messagingChannels.id,
      people: sql<number>`(select count(*)::int from (${members}) as capped)`,
    })
    .from(messagingChannels)
    .where(
      and(eq(messagingChannels.tenantId, ctx.tenantId), inArray(messagingChannels.id, unsettled))
    )
  // A guest does not call a whole community channel, however few are in it yet.
  const closed = new Set(
    isGuestRole(role) ? channels.filter(c => c.isCommunity).map(c => c.id) : []
  )
  for (const row of counted)
    if (row.people <= CHANNEL_MENTION_OPEN_MAX && !closed.has(row.id)) allowed.add(row.id)
  return allowed
}

export async function requireChannelMention(db: Db, ctx: PersonCtx, channel: Asked) {
  if (!(await mentionableChannels(db, ctx, [channel])).has(channel.id))
    ctx.forbidden(
      'Only the channel’s creator, owners and admins can use @channel here',
      'channel_mention_limited'
    )
}
