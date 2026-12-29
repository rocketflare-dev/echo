/** What a guest who has just accepted is put in: the channels their invitation was for. */
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { teamInvitations } from '@rocketflare/kit-sdk/schema-symbols'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingChannels,
  messagingGuestInvitations,
} from '../../db/schema'

/**
 * The private channels of the invitation the caller accepted last, which is the one that brought them in.
 * What was kept of it, and of any they accepted before, is forgotten: so being removed and invited again
 * never opens what they had the first time. An invitation not accepted is never trusted.
 */
export async function takeInvitedChannels(
  tx: PersonCtx['db'],
  { tenantId, user }: PersonCtx
): Promise<MessagingChannelRow[]> {
  const i = teamInvitations
  const accepted = await tx
    .select({ id: i.id })
    .from(i)
    .where(
      and(
        eq(i.tenantId, tenantId),
        eq(i.role, GUEST_ROLE),
        isNotNull(i.acceptedAt),
        sql`lower(${i.email}) = ${user.email.toLowerCase()}`
      )
    )
    .orderBy(desc(i.acceptedAt))
  const [latest] = accepted
  if (!latest) return []
  const g = messagingGuestInvitations
  const found = await tx
    .select({ channel: messagingChannels })
    .from(g)
    .innerJoin(
      messagingChannels,
      and(eq(messagingChannels.tenantId, g.tenantId), eq(messagingChannels.id, g.channelId))
    )
    .where(
      and(
        eq(g.tenantId, tenantId),
        eq(g.invitationId, latest.id),
        eq(messagingChannels.kind, 'private'),
        // A community channel is joined from its page alone.
        eq(messagingChannels.isCommunity, false)
      )
    )
    // Everyone locks them in one order.
    .orderBy(asc(messagingChannels.id))
  await tx.delete(g).where(
    and(
      eq(g.tenantId, tenantId),
      inArray(
        g.invitationId,
        accepted.map(row => row.id)
      )
    )
  )
  return found.map(row => row.channel)
}
