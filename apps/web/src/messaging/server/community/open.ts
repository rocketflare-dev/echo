/**
 * Which channels a member of the workspace reads without having joined (`@rocketflare/shared/community`). It imports
 * no service, so any of them may import it. A guest reads none of them this way: whoever asks says so too.
 */
import { eq, or, type SQL } from 'drizzle-orm'
import { type MessagingChannelRow, messagingChannels } from '../../db/schema'

export type Openness = Pick<MessagingChannelRow, 'kind' | 'isCommunity'>

/**
 * A member reads it like a public channel. A community channel is stored `private`, so whatever asks only for
 * `kind = 'public'` (what learns from public channels) leaves it alone.
 */
export const openToMembers = (channel: Openness): boolean =>
  channel.kind === 'public' || channel.isCommunity

/**
 * `../access.ts`'s rule, for a row in hand: a public channel is everyone's but a guest's, who has none; a
 * community channel its members' and every colleague's; the rest their members'.
 */
export function mayRead(channel: Openness, guest: boolean, inIt: boolean): boolean {
  if (channel.kind === 'public') return !guest
  return inIt || (channel.isCommunity && !guest)
}

/** `openToMembers`, for a query with `messaging_channels` in its `from`. */
export const isOpenToMembers = or(
  eq(messagingChannels.kind, 'public'),
  eq(messagingChannels.isCommunity, true)
) as SQL

/** The kind a client is told: members treat a community channel as a public one. */
export const shownKind = (channel: Openness): MessagingChannelRow['kind'] =>
  channel.isCommunity ? 'public' : channel.kind
