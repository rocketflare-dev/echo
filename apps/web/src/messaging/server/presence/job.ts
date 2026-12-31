/**
 * `messaging.check-active`: whether someone the others were told is active still is. Asked for as they become active,
 * for when their time is up, and again for as long as they are. Then the others are told that they are away.
 *
 * A message on the queue cannot be taken back, and may come twice: one that finds something else told since does
 * nothing, as when they chose to appear offline.
 */
import { tenantDatabase } from '@rocketflare/kit-sdk/db'
import { nudgeEntity } from '@rocketflare/kit-sdk/events'
import { type JobHandler, jobCtx } from '@rocketflare/kit-sdk/jobs'
import { stepRealtime } from '@rocketflare/kit-sdk/realtime-step'
import { ACTIVE_MS, type CHECK_ACTIVE_JOB, TOLD_MS } from '@rocketflare/shared/presence/index'
import { and, eq, gt, lte } from 'drizzle-orm'
import { messagingPresence } from '../../db/schema'
import { nudgePresence } from '../nudges'
import { queueCheck, shown } from './service'

/** Told of again while this much is left, so that a late check still comes in time. */
const TELL_AGAIN_MS = ACTIVE_MS + 5 * 60_000

export const handleCheckActive: JobHandler<typeof CHECK_ACTIVE_JOB> = async (job, raw) => {
  const base = jobCtx(raw)
  const { tenantId, userId } = job.payload
  const ctx = { ...base, tenantId, db: tenantDatabase(base.db, tenantId) }
  const p = messagingPresence
  const now = new Date()
  const asTold = and(
    eq(p.tenantId, tenantId),
    eq(p.userId, userId),
    eq(p.toldUntil, new Date(job.payload.toldUntil))
  )
  const [held] = await ctx.db.select().from(p).where(asTold)
  if (!held?.toldUntil) return
  const active = held.activeUntil !== null && held.activeUntil > now
  if (active && held.toldUntil.getTime() - now.getTime() > TELL_AGAIN_MS) {
    await queueCheck(ctx, held)
    return
  }
  const [row] = await ctx.db
    .update(p)
    .set({ toldUntil: active ? new Date(now.getTime() + TOLD_MS) : null })
    // Back since it was read, they have told the others themselves.
    .where(and(asTold, active ? gt(p.activeUntil, now) : lte(p.activeUntil, now)))
    .returning()
  if (!row) return
  await queueCheck(ctx, row)
  const step = stepRealtime(base.platform.realtime)
  await nudgePresence(
    {
      db: ctx.db,
      tenantId,
      userId,
      realtime: step.realtime,
      nudge: entity => nudgeEntity(step.realtime, tenantId, entity),
    },
    shown(row, now)
  )
  await step.settle()
}
