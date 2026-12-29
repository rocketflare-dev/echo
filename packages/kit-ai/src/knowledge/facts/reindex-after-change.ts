/**
 * App edit (Echo). After an organisation's embeddings model changed: its facts are embedded with the new one, as its
 * documents are (`../documents/reindex.ts`). Never throws: Settings → Facts still shows what is left, with the button.
 */
import { enqueueJob, type ValidatedJobs } from '@rocketflare/kit-core/jobs/internal/producer'
import type { Logger } from '@rocketflare/kit-core/observability/logger'
import type { Platform } from '@rocketflare/kit-core/platform/types'
import type { AiConfig } from '../../config'
import { resolveEmbeddingsModel } from '../../models/internal/resolve'
import type { AiKnowledgeDatabase } from '../internal/database'
import { countIndexedFacts } from './nearest'

export async function reindexFactsAfterChange(
  db: AiKnowledgeDatabase,
  cfg: AiConfig,
  platform: Pick<Platform, 'ai'>,
  logger: Pick<Logger, 'warn'>,
  jobs: ValidatedJobs | undefined | null,
  tenantId: string,
  before: string | null
): Promise<void> {
  try {
    const after = await resolveEmbeddingsModel(db, cfg, platform, tenantId)
    if (!after || after === before) return
    if ((await countIndexedFacts(db, tenantId, after)).stale === 0) return
    await enqueueJob(jobs, { type: 'knowledge.reindex-facts', payload: { tenantId } })
  } catch (err) {
    logger.warn(
      { tenantId, kind: err instanceof Error ? err.name : 'unknown' },
      'knowledge.reindex-facts: not enqueued after a change of model'
    )
  }
}
