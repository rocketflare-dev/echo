/**
 * Every hour, end what nothing else will: a job dropped because its asker left or messaging was
 * turned off, or a run stopped by force, which announces nothing.
 */
import { perTenantTask, type TenantCronCtx } from '@rocketflare/kit-sdk/jobs'
import { and, eq, isNull, lt } from 'drizzle-orm'
import { messagingMessages } from '../../db/schema'
import { endReply } from './reply'

/** Far longer than a run takes. */
export const ECHO_GIVE_UP_MINUTES = 30
const BATCH = 500

export async function sweepReplies(ctx: TenantCronCtx): Promise<void> {
  const m = messagingMessages
  const stale = await ctx.db
    .select({ channelId: m.channelId, questionId: m.echoQuestionId })
    .from(m)
    .where(
      and(
        eq(m.tenantId, ctx.tenantId),
        eq(m.echoState, 'thinking'),
        isNull(m.deletedAt),
        // Since it was last touched: an approved one starts thinking again long after it was asked.
        lt(m.updatedAt, new Date(Date.now() - ECHO_GIVE_UP_MINUTES * 60_000))
      )
    )
    .limit(BATCH)
  for (const { channelId, questionId } of stale)
    if (questionId) await endReply(ctx, channelId, questionId, { kind: 'failed' })
}

export const endStaleReplies = perTenantTask('messaging.end-stale-echo', sweepReplies)
