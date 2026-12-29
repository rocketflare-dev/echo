/**
 * Who one message notifies, and on which browsers and phones: one query, asked of the database when the
 * notification is about to leave. It takes nothing from the send: not the membership, not the role.
 */
import { rolesThatCan } from '@rocketflare/kit-sdk/access'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import type { PluginContext } from '@rocketflare/kit-sdk/types'
import { MESSAGING_CHANNEL_SUBJECT, MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { and, eq, gt, inArray, isNull, ne, not, or, sql } from 'drizzle-orm'
import {
  messagingChannelMembers,
  messagingChannels,
  messagingMentions,
  messagingMessages,
  messagingNotificationSettings,
  messagingPushDevices,
  messagingThreadMembers,
} from '../../db/schema'
import { hasBlocked } from '../blocking/rules'
import { readsPublicChannels } from '../guests/rules'
import type { Db } from '../store'

export interface Target {
  channelId: string
  messageId: string
  rootId: string | null
  authorId: string | null
}

/**
 * Whether messaging is open to this person here (Settings → Domains): not turned off and, where it
 * is restricted to groups, an owner or admin or in a group that holds a grant. A job has no request
 * whose mount would ask this.
 */
const domainOpen = (tenantId: string) => sql`(
  not exists (
    select 1 from domain_settings ds where ds.tenant_id = ${tenantId}
      and ds.domain = ${MESSAGING_ID} and ds.enabled = false
  ) and (
    not exists (
      select 1 from domain_settings ds where ds.tenant_id = ${tenantId}
        and ds.domain = ${MESSAGING_ID} and ds.access = 'groups'
    )
    or ${tenantUsers.role} in ('owner', 'admin')
    or ${users.isGlobalAdmin}
    or exists (
      select 1 from domain_grants dg
      inner join group_members gm on gm.group_id = dg.group_id and gm.tenant_id = dg.tenant_id
      where dg.tenant_id = ${tenantId} and dg.domain = ${MESSAGING_ID}
        and gm.user_id = ${tenantUsers.userId}
    )
  )
)`

export async function recipientDevices(
  ctx: Pick<PluginContext, 'units'> & { db: Db },
  tenantId: string,
  target: Target,
  { seenSince, deviceIds }: { seenSince: Date; deviceIds?: string[] }
) {
  const d = messagingPushDevices
  const member = messagingChannelMembers
  const m = messagingMessages
  const mention = messagingMentions
  const thread = messagingThreadMembers
  const quiet = messagingNotificationSettings
  const { channelId, messageId, rootId, authorId } = target
  // A mention the message was sent with: one an edit added since notifies nobody.
  const mentioned = sql`(${mention.userId} is not null and ${mention.createdAt} <= ${m.createdAt})`

  const mayRead = rolesThatCan(ctx, 'read', MESSAGING_CHANNEL_SUBJECT)

  return ctx.db
    .select({
      id: d.id,
      kind: d.kind,
      endpoint: d.endpoint,
      p256dh: d.p256dh,
      auth: d.auth,
      quietStart: quiet.quietStart,
      quietEnd: quiet.quietEnd,
      quietTimeZone: quiet.quietTimeZone,
    })
    .from(d)
    .innerJoin(
      m,
      and(
        eq(m.tenantId, d.tenantId),
        eq(m.channelId, channelId),
        eq(m.id, messageId),
        isNull(m.deletedAt),
        // A private message is news to its person alone.
        or(isNull(m.privateToUserId), eq(m.privateToUserId, d.userId))
      )
    )
    .innerJoin(
      messagingChannels,
      and(eq(messagingChannels.tenantId, d.tenantId), eq(messagingChannels.id, m.channelId))
    )
    .innerJoin(
      member,
      and(
        eq(member.tenantId, d.tenantId),
        eq(member.channelId, m.channelId),
        eq(member.userId, d.userId)
      )
    )
    .innerJoin(
      tenantUsers,
      and(eq(tenantUsers.tenantId, d.tenantId), eq(tenantUsers.userId, d.userId))
    )
    .innerJoin(users, eq(users.id, d.userId))
    .leftJoin(
      mention,
      and(
        eq(mention.tenantId, d.tenantId),
        eq(mention.messageId, m.id),
        eq(mention.userId, d.userId)
      )
    )
    .leftJoin(
      thread,
      and(
        eq(thread.tenantId, d.tenantId),
        // The original of a channel's own message is nobody's thread here.
        eq(thread.rootId, rootId ?? messageId),
        eq(thread.userId, d.userId)
      )
    )
    .leftJoin(quiet, and(eq(quiet.tenantId, d.tenantId), eq(quiet.userId, d.userId)))
    .where(
      and(
        eq(d.tenantId, tenantId),
        deviceIds ? inArray(d.id, deviceIds) : undefined,
        authorId ? ne(d.userId, authorId) : undefined,
        // Nothing from someone they have blocked, however it would reach them.
        not(hasBlocked(ctx.db, tenantId, d.userId, m.authorUserId)),
        gt(d.lastSeenAt, seenSince),
        // In the workspace, not a visiting platform admin, not blocked, and messaging open to them.
        inArray(tenantUsers.role, mayRead as (typeof tenantUsers.$inferSelect.role)[]),
        // A guest hears of no public channel, though they joined it before they were one.
        or(ne(messagingChannels.kind, 'public'), readsPublicChannels),
        isNull(users.blockedAt),
        domainOpen(tenantId),
        // Not read yet, on any device.
        rootId
          ? sql`coalesce(${thread.lastReadSeq}, 0) < ${m.seq}`
          : sql`${member.lastReadSeq} < ${m.seq}`,
        isNull(mention.readAt),
        ne(member.notify, 'muted'),
        or(
          eq(messagingChannels.kind, 'dm'),
          mentioned,
          rootId ? undefined : eq(member.notify, 'all')
        )
      )
    )
}
