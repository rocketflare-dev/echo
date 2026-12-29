/** A person's own conversation with Echo: a direct message whose `dm_key` no set of people can have. */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { and, eq, exists, isNull, notExists, notLike, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import {
  type MessagingChannelRow,
  messagingChannelMembers,
  messagingChannels,
} from '../../db/schema'

const PREFIX = 'echo:'
export const echoDmKey = (userId: string) => `${PREFIX}${userId}`

export const isEchoConversation = (channel: Pick<MessagingChannelRow, 'dmKey'>) =>
  channel.dmKey?.startsWith(PREFIX) ?? false

/** Whose conversation with Echo this is; `null` for any other. */
export const echoPersonOf = (channel: Pick<MessagingChannelRow, 'dmKey'>) =>
  isEchoConversation(channel) ? (channel.dmKey as string).slice(PREFIX.length) : null

/** For a query with `messaging_channels` in its `from`: what nothing searches, indexes or cites. */
export const notEchoConversation = () =>
  or(isNull(messagingChannels.dmKey), notLike(messagingChannels.dmKey, `${PREFIX}%`))

/**
 * For a query with `messaging_channels` in its `from`, beside `readableBy`: how far a question asked
 * in `channelId` may look. Public channels and that conversation; everything the asker reads only
 * where the database says it is their own with Echo. No Echo conversation is ever part of it. Nor is a
 * community channel, but when asked in it: strangers write there, and elsewhere what a person always allows
 * runs unasked (`always.ts`).
 *
 * With a guest in it, or in a community channel, that conversation alone: a guest reads the answer. `alone` is what a run decided
 * at its start. Left out, the database is asked by the query itself, so a guest who has just joined
 * counts. `false` is for checking what an answer made before they joined drew on.
 */
export function askedReach(
  { db, tenantId, userId }: { db: RequestCtx['db']; tenantId: string; userId: string },
  channelId: string,
  alone?: boolean
) {
  if (alone) return and(notEchoConversation(), eq(messagingChannels.id, channelId))
  const m = messagingChannelMembers
  const noGuest = notExists(
    db
      .select({ one: sql`1` })
      .from(m)
      .innerJoin(
        tenantUsers,
        and(eq(tenantUsers.tenantId, m.tenantId), eq(tenantUsers.userId, m.userId))
      )
      .where(
        and(eq(m.tenantId, tenantId), eq(m.channelId, channelId), eq(tenantUsers.role, GUEST_ROLE))
      )
  )
  const askedIn = alias(messagingChannels, 'asked_in')
  const theirOwn = exists(
    db
      .select({ one: sql`1` })
      .from(askedIn)
      .where(
        and(
          eq(askedIn.tenantId, tenantId),
          eq(askedIn.id, channelId),
          eq(askedIn.dmKey, echoDmKey(userId))
        )
      )
  )
  // A community channel counts as read by a guest even with none in it.
  const notCommunity = notExists(
    db
      .select({ one: sql`1` })
      .from(askedIn)
      .where(
        and(
          eq(askedIn.tenantId, tenantId),
          eq(askedIn.id, channelId),
          eq(askedIn.isCommunity, true)
        )
      )
  )
  return and(
    notEchoConversation(),
    or(
      and(
        eq(messagingChannels.kind, 'public'),
        alone === false ? undefined : and(noGuest, notCommunity)
      ),
      eq(messagingChannels.id, channelId),
      and(theirOwn, eq(messagingChannels.isCommunity, false))
    )
  )
}
