/**
 * App edit (Echo). `knowledge.reindex-facts`: embed the facts of one organisation that meaning does not find yet,
 * a bounded number a message, and then the same message again while any are left. Asked for in Settings → Facts, and
 * by a change of the embeddings model. A message that comes twice finds nothing left to do.
 */
import type { JobOf } from '@rocketflare/kit-contracts/registry/jobs'
import type { JobContext } from '@rocketflare/kit-core/jobs/internal/consumer'
import { enqueueJob } from '@rocketflare/kit-core/jobs/internal/producer'
import { reindexFacts } from './nearest'

export async function handleKnowledgeReindexFacts(
  job: JobOf<'knowledge.reindex-facts'>,
  ctx: Pick<JobContext, 'db' | 'config' | 'platform' | 'logger'>
): Promise<void> {
  const { tenantId } = job.payload
  const status = await reindexFacts(ctx.db, ctx.config, ctx.platform, tenantId)
  if (status === 'more') {
    await enqueueJob(ctx.platform.jobs, { type: job.type, payload: { tenantId } })
  }
  ctx.logger.info({ tenantId, status }, 'knowledge.reindex-facts')
}
