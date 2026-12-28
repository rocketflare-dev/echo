/**
 * Every hour, queue what was lost or put off: a place quiet for a while and not read, or changed since; and
 * a stretch written down whose facts were never read, because a job was lost or the day's spending was reached.
 */
import { perTenantTask, type TenantCronCtx } from '@rocketflare/kit-sdk/jobs'
import { documents } from '@rocketflare/kit-sdk/schema-symbols'
import { QUIET_MINUTES, READ_CHAT_JOB } from '@rocketflare/shared/pause-reading/index'
import { and, asc, eq, gt, isNotNull, lt, sql } from 'drizzle-orm'
import { messagingFactReading, messagingFactStretches } from '../../db/schema'
import { FACTS_FEATURE } from './settings'

/** Of one workspace in one run; the next takes the rest. */
const PLACES_MAX = 500
/** One that still cannot be read after this is left. */
const GIVE_UP_DAYS = 3
const long = sql`now() - make_interval(mins => ${QUIET_MINUTES * 2}::int)`

export async function sweepChat({ db, tenantId, enqueueMany }: TenantCronCtx): Promise<void> {
  const r = messagingFactReading
  const s = messagingFactStretches
  const [unread, changed, unfinished] = await Promise.all([
    db
      .select({ channelId: r.channelId, placeId: r.placeId })
      .from(r)
      .where(and(eq(r.tenantId, tenantId), gt(r.unread, 0), lt(r.lastMessageAt, long)))
      .orderBy(asc(r.lastMessageAt))
      .limit(PLACES_MAX),
    db
      .selectDistinct({ channelId: s.channelId, placeId: s.placeId })
      .from(s)
      .where(and(eq(s.tenantId, tenantId), isNotNull(s.dueRev), lt(s.updatedAt, long)))
      .limit(PLACES_MAX),
    db
      .select({ documentId: documents.id, contentHash: documents.contentHash })
      .from(s)
      .innerJoin(documents, and(eq(documents.tenantId, s.tenantId), eq(documents.id, s.documentId)))
      .where(
        and(
          eq(s.tenantId, tenantId),
          // One a person asked for holds only what they asked for: no model reads it.
          eq(s.asked, false),
          lt(s.updatedAt, long),
          gt(s.updatedAt, sql`now() - make_interval(days => ${GIVE_UP_DAYS}::int)`),
          sql`${documents.factsReadHash} is distinct from ${documents.contentHash}`
        )
      )
      .limit(PLACES_MAX),
  ])
  if (unfinished.length)
    await enqueueMany(
      unfinished.map(({ documentId, contentHash }) => ({
        type: 'knowledge.extract',
        payload: { tenantId, documentId, contentHash: contentHash ?? undefined },
      }))
    )
  const places = new Map([...unread, ...changed].map(one => [one.placeId, one]))
  if (!places.size) return
  await enqueueMany(
    [...places.values()].map(({ channelId, placeId }) => ({
      type: READ_CHAT_JOB,
      payload: { channelId, rootId: placeId === channelId ? null : placeId },
    }))
  )
}

export const readDueChat = perTenantTask('messaging.read-due-chat', sweepChat, {
  feature: FACTS_FEATURE,
})
