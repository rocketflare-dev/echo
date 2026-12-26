/** A person's own conversation with Echo: a direct message whose `dm_key` no set of people can have. */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { and, eq, exists, isNull, notLike, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { type MessagingChannelRow, messagingChannels } from '../../db/schema'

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
 * where the database says it is their own with Echo. No Echo conversation is ever part of it.
 */
export function askedReach(
  { db, tenantId, userId }: { db: RequestCtx['db']; tenantId: string; userId: string },
  channelId: string
) {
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
  return and(
    notEchoConversation(),
    or(eq(messagingChannels.kind, 'public'), eq(messagingChannels.id, channelId), theirOwn)
  )
}
