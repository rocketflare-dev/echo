/** Every hour, queue what was lost or put off: a place quiet for a while and not read, for a failed call or the day's cap. */
import { perTenantTask, type TenantCronCtx } from '@rocketflare/kit-sdk/jobs'
import { QUIET_MINUTES } from '@rocketflare/shared/pause-reading/index'
import { NOTICE_JOB } from '@rocketflare/shared/signals-reading/index'
import { and, asc, eq, gt, lt, sql } from 'drizzle-orm'
import { messagingNoticeReading } from '../../db/schema'

/** Of one workspace in one run; the next takes the rest. */
const PLACES_MAX = 500
/** One that still cannot be read after this is left until somebody speaks there again. */
const GIVE_UP_DAYS = 3

export async function sweepNotices({
  db,
  config,
  platform,
  tenantId,
  enqueueMany,
}: TenantCronCtx): Promise<void> {
  const r = messagingNoticeReading
  const due = await db
    .select({ channelId: r.channelId, placeId: r.placeId })
    .from(r)
    .where(
      and(
        eq(r.tenantId, tenantId),
        gt(r.unread, 0),
        lt(r.lastMessageAt, sql`now() - make_interval(mins => ${QUIET_MINUTES * 2}::int)`),
        gt(r.lastMessageAt, sql`now() - make_interval(days => ${GIVE_UP_DAYS}::int)`)
      )
    )
    .orderBy(asc(r.lastMessageAt))
    .limit(PLACES_MAX)
  if (!due.length) return
  const { clefMaySpend } = await import('@rocketflare/kit-ai/decisions/clef-only')
  if (!(await clefMaySpend({ db, config, platform, tenantId }))) return
  await enqueueMany(
    due.map(({ channelId, placeId }) => ({
      type: NOTICE_JOB,
      payload: { channelId, rootId: placeId === channelId ? null : placeId },
    }))
  )
}

export const noticeDue = perTenantTask('messaging.notice-due', sweepNotices)
