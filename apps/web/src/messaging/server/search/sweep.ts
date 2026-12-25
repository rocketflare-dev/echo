/**
 * Every hour, queue each thread still marked: all of them from before search existed, and any whose
 * job was lost. One run queues up to `THREADS_PER_RUN`, spread over the next minutes by delay, so a
 * big workspace finishes from one run, inside the embedding service's rate limit, and other jobs are
 * not stuck behind it. The newest threads are found by their words even before that
 * (`find-messages.ts`).
 */
import { perTenantTask, type TenantCronCtx } from '@rocketflare/kit-sdk/jobs'
import { INDEX_THREAD_JOB } from '@rocketflare/shared/messaging/index'
import { and, asc, eq, gt, isNotNull, isNull } from 'drizzle-orm'
import { messagingMessages } from '../../db/schema'
import { indexThread } from './index-thread'

/** Workers AI allows 3,000 embedding requests a minute; new messages need some of them. */
const THREADS_PER_MINUTE = 2_000
/** 50 minutes' worth, so a run is done before the next one looks. */
const THREADS_PER_RUN = 100_000
const PAGE = 500

function dueThreads(ctx: TenantCronCtx, after: string | undefined) {
  const m = messagingMessages
  return ctx.db
    .select({ channelId: m.channelId, rootId: m.id })
    .from(m)
    .where(
      and(
        eq(m.tenantId, ctx.tenantId),
        isNotNull(m.indexDueRev),
        isNull(m.rootId),
        after ? gt(m.id, after) : undefined
      )
    )
    .orderBy(asc(m.id))
    .limit(PAGE)
}

export async function sweepThreads(ctx: TenantCronCtx): Promise<void> {
  let page = await dueThreads(ctx, undefined)
  const [first] = page
  if (!first) return
  // The first is indexed here: with no embeddings provider every queued one would do nothing.
  try {
    if ((await indexThread(ctx, ctx.tenantId, first)) === 'no_embeddings') {
      ctx.logger.warn(
        { tenantId: ctx.tenantId },
        'messaging: no embeddings provider, so messages are found by their words only'
      )
      return
    }
  } catch (err) {
    ctx.logger.warn({ err, rootId: first.rootId }, 'messaging: a thread was not indexed')
  }
  let queued = 0
  while (page.length && queued < THREADS_PER_RUN) {
    await ctx.enqueueMany(
      page.map(payload => ({ type: INDEX_THREAD_JOB, payload })),
      { delaySeconds: Math.floor((queued * 60) / THREADS_PER_MINUTE) }
    )
    queued += page.length
    page = page.length < PAGE ? [] : await dueThreads(ctx, page.at(-1)?.rootId)
  }
  ctx.logger.info({ tenantId: ctx.tenantId, queued }, 'messaging: queued threads to index')
}

export const indexDueThreads = perTenantTask('messaging.index-due-threads', sweepThreads)
