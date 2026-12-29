/**
 * App edit (Echo): typed questions to Clef on Workers AI and to nothing else, whatever engine is configured.
 *
 * Echo reads private conversations for their own members (`apps/web/src/messaging/server/noticing/`). That text goes to
 * no other company, so this never falls back to TypeSafe or to a chat model, as `resolveDecisions` would.
 * It is metered as `knowledge.extraction` and stops at the workspace's daily cap. Every failure is `null`: say nothing.
 */
import type {
  DecisionAnswers,
  DecisionRequest,
} from '@rocketflare/kit-contracts/ai/internal/decisions'
import { WORKERS_AI_DECISION_MODEL } from '@rocketflare/kit-contracts/ai/config'
import { KNOWLEDGE_USAGE_FEATURES } from '@rocketflare/kit-contracts/ai/usage'
import type { Platform } from '@rocketflare/kit-core/platform/types'
import type { AiConfig } from '../config'
import { knowledgeExtractionAllowed, recordKnowledgeUsage } from '../spend/usage'
import { createClefClient } from './clef'
import { tracedAsk } from './traced'

/** For the small question asked of every message: a sixth of the price, and less exact. */
export const CLEF_FLASH = '@cf/cloudflare/clef-flash'

type SpendDatabase = Parameters<typeof knowledgeExtractionAllowed>[0]

export interface ClefAsker {
  db: SpendDatabase
  config: Pick<AiConfig, 'KNOWLEDGE_TENANT_DAILY_COST_USD' | 'PLATFORM_DECISIONS_ENGINE'>
  platform: Pick<Platform, 'ai'>
  tenantId: string
  logger?: { warn: (fields: object, message: string) => void }
}

/** Whether there is a Clef to ask at all. */
export const clefIsThere = ({ config, platform }: Pick<ClefAsker, 'config' | 'platform'>) =>
  platform.ai !== null && config.PLATFORM_DECISIONS_ENGINE === 'clef'

/** Today's spending has not reached the workspace's cap. Asked once for each job, not for each question. */
export const clefMaySpend = ({ db, config, tenantId }: ClefAsker) =>
  knowledgeExtractionAllowed(db, config, tenantId)

export async function askClef(
  asker: ClefAsker,
  request: DecisionRequest,
  model: string = WORKERS_AI_DECISION_MODEL
): Promise<DecisionAnswers | null> {
  const { platform, tenantId, db } = asker
  if (!platform.ai || !clefIsThere(asker)) return null
  const client = createClefClient({ ai: platform.ai })
  try {
    const { answers, usage } = await tracedAsk({ provider: 'workers_ai', model }, request, () =>
      client.ask(request, { model })
    )
    await recordKnowledgeUsage(db, [
      {
        tenantId,
        feature: KNOWLEDGE_USAGE_FEATURES.extraction,
        provider: 'workers_ai',
        model,
        inputTokens: usage.inputTokens,
      },
    ])
    return answers
  } catch (error) {
    // The kind of failure alone: a message could carry what was read.
    const kind = error instanceof Error ? error.name : 'unknown'
    asker.logger?.warn({ kind, model }, 'clef: no answer')
    return null
  }
}
