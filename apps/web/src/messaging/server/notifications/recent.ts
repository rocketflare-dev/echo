/**
 * What would notify the caller of the last minute's messages, for the desktop app: it has no browser
 * push, so it asks when the live connection says something changed. The rules are the ones a push
 * follows (`recipients.ts`); `notifications.test.ts` runs both over the same messages.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import type {
  RecentNotifications,
  RecentNotificationsQuery,
} from '@rocketflare/shared/notifications/index'
import { and, asc, desc, eq, gt, inArray, isNull, ne, not, or, sql } from 'drizzle-orm'
import {
  messagingApps,
  messagingChannelMembers,
  messagingChannels,
  messagingFiles,
  messagingMentions,
  messagingMessages,
  messagingNotificationSettings,
  messagingThreadMembers,
} from '../../db/schema'
import { requireWorkspaceMember } from '../access'
import { hasBlocked } from '../blocking/rules'
import { readsChannel } from '../guests/rules'
import { plainText } from '../search/text'
import { appOfMessage } from '../store'
import { pushPayload } from './content'
import { isQuietAt } from './quiet'

const WINDOW_SECONDS = 60
const MOST = 20
/** Only a channel's last changes are read, by their index: a minute holds fewer. */
const CHANGES = 500

export async function recentNotifications(
  ctx: RequestCtx,
  { channels }: RecentNotificationsQuery
): Promise<RecentNotifications> {
  await requireWorkspaceMember(ctx)
  const { tenantId, userId } = ctx
  const m = messagingMessages
  const c = messagingChannels
  const member = messagingChannelMembers
  const mention = messagingMentions
  const thread = messagingThreadMembers
  const quiet = messagingNotificationSettings
  // Echo's message is made when it is asked, and says something once it has answered.
  const saidAt = sql`case when ${m.echoState} is null then ${m.createdAt} else ${m.updatedAt} end`

  const found = await ctx.db
    .select({
      messageId: m.id,
      channelId: m.channelId,
      channelName: c.name,
      rootId: m.rootId,
      seq: m.seq,
      body: m.body,
      createdAt: m.createdAt,
      echoState: m.echoState,
      authorName: sql<string | null>`coalesce(${users.name}, ${messagingApps.name})`,
      quietStart: quiet.quietStart,
      quietEnd: quiet.quietEnd,
      quietTimeZone: quiet.quietTimeZone,
    })
    .from(m)
    .innerJoin(c, and(eq(c.tenantId, m.tenantId), eq(c.id, m.channelId)))
    .innerJoin(
      member,
      and(
        eq(member.tenantId, m.tenantId),
        eq(member.channelId, m.channelId),
        eq(member.userId, userId)
      )
    )
    .leftJoin(users, eq(users.id, m.authorUserId))
    .leftJoin(messagingApps, appOfMessage)
    .leftJoin(
      mention,
      and(eq(mention.tenantId, m.tenantId), eq(mention.messageId, m.id), eq(mention.userId, userId))
    )
    .leftJoin(
      thread,
      and(
        eq(thread.tenantId, m.tenantId),
        eq(thread.rootId, sql`coalesce(${m.rootId}, ${m.id})`),
        eq(thread.userId, userId)
      )
    )
    .leftJoin(quiet, and(eq(quiet.tenantId, m.tenantId), eq(quiet.userId, userId)))
    .where(
      and(
        eq(m.tenantId, tenantId),
        inArray(m.channelId, channels),
        readsChannel(ctx),
        gt(m.rev, sql`${c.lastRev} - ${CHANGES}`),
        sql`${saidAt} > now() - make_interval(secs => ${WINDOW_SECONDS})`,
        isNull(m.deletedAt),
        or(isNull(m.echoState), eq(m.echoState, 'answered')),
        or(isNull(m.privateToUserId), eq(m.privateToUserId, userId)),
        sql`${m.authorUserId} is distinct from ${userId}`,
        not(hasBlocked(ctx.db, tenantId, userId, m.authorUserId)),
        // Not read yet, on any device.
        sql`case when ${m.rootId} is null then ${member.lastReadSeq}
          else coalesce(${thread.lastReadSeq}, 0) end < ${m.seq}`,
        isNull(mention.readAt),
        ne(member.notify, 'muted'),
        or(
          eq(c.kind, 'dm'),
          // One an edit added since notifies nobody.
          sql`(${mention.userId} is not null and ${mention.createdAt} <= ${m.createdAt})`,
          and(isNull(m.rootId), eq(member.notify, 'all'))
        )
      )
    )
    .orderBy(desc(saidAt))
    .limit(MOST)

  const now = new Date()
  const due = found
    .filter(({ quietStart: start, quietEnd: end, quietTimeZone: timeZone, createdAt }) => {
      if (!start || !end || !timeZone) return true
      const hours = { start, end, timeZone }
      return !isQuietAt(hours, createdAt) && !isQuietAt(hours, now)
    })
    .reverse()
  if (!due.length) return { items: [] }

  const files = await ctx.db
    .select({ messageId: messagingFiles.messageId, name: messagingFiles.name })
    .from(messagingFiles)
    .where(
      and(
        eq(messagingFiles.tenantId, tenantId),
        inArray(
          messagingFiles.messageId,
          due.map(said => said.messageId)
        )
      )
    )
    .orderBy(asc(messagingFiles.position))
  const asText = await plainText(
    ctx.db,
    tenantId,
    due.map(said => said.body),
    ctx,
    false
  )
  return {
    items: due.map(said =>
      pushPayload({
        ...said,
        tenantId,
        authorName: said.echoState ? ECHO_NAME : said.authorName,
        text: asText(said.body),
        fileNames: files.filter(f => f.messageId === said.messageId).map(f => f.name),
      })
    ),
  }
}
