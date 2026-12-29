/**
 * App edit (Echo): typed questions, from a unit's job, to the decision model this workspace is set to use: its own (Settings,
 * Providers), else the server's, else Clef where there is Cloudflare's Workers AI. Never a chat model, as `resolveDecisions`
 * falls back to: these are asked of every message, and its scores are guesses.
 *
 * For text that all of a workspace may read. What only some may read goes to `clef-only.ts`.
 * It is metered as `knowledge.extraction`. A failed question is `null`: say nothing.
 */

import { WORKERS_AI_DECISION_MODEL } from '@rocketflare/kit-contracts/ai/config'
import type {
  DecisionAnswers,
  DecisionRequest,
} from '@rocketflare/kit-contracts/ai/internal/decisions'
import { KNOWLEDGE_USAGE_FEATURES } from '@rocketflare/kit-contracts/ai/usage'
import type { Platform } from '@rocketflare/kit-core/platform/types'
import type { AiConfig } from '../config'
import { AiNotConfiguredError } from '../models/internal/errors'
import { resolveDecisions } from '../models/internal/resolve'
import {
  type KnowledgeUsageBook,
  knowledgeExtractionAllowed,
  recordKnowledgeUsage,
} from '../spend/usage'
import { createClefClient } from './clef'
import { tracedAsk } from './traced'

export { type KnowledgeUsageBook, knowledgeUsageBook } from '../spend/usage'

export interface DeciderDeps {
  db: Parameters<typeof resolveDecisions>[0] & Parameters<typeof knowledgeExtractionAllowed>[0]
  config: AiConfig
  platform: Pick<Platform, 'ai'>
  tenantId: string
  logger?: { warn: (fields: object, message: string) => void }
  /** Where a job of many questions keeps what they spent, to write it once; each is written at once when absent. */
  book?: KnowledgeUsageBook
}

export type Decide = (request: DecisionRequest) => Promise<DecisionAnswers | null>

/** Who answers, or `null` where there is no decision model. */
export async function decisionModelOf({ db, config, platform, tenantId }: DeciderDeps) {
  const clef =
    platform.ai && config.PLATFORM_DECISIONS_ENGINE === 'clef'
      ? {
          client: createClefClient({ ai: platform.ai }),
          provider: 'workers_ai' as const,
          model: WORKERS_AI_DECISION_MODEL,
        }
      : null
  try {
    const found = await resolveDecisions(db, config, platform, tenantId, { fallbackSystem: '' })
    return found.method === 'llm_self_report' ? clef : found
  } catch (error) {
    if (error instanceof AiNotConfiguredError) return clef
    throw error
  }
}

/** To ask with for one job. `null` where there is no decision model, or today's spending has reached the workspace's cap. */
export async function workspaceDecider(deps: DeciderDeps): Promise<Decide | null> {
  const { db, config, tenantId, logger, book } = deps
  const found = await decisionModelOf(deps)
  if (!found || !(await knowledgeExtractionAllowed(db, config, tenantId))) return null
  const { client, provider, model } = found
  return async request => {
    try {
      const { answers, usage } = await tracedAsk({ provider, model }, request, () =>
        client.ask(request, { model })
      )
      const spent = {
        tenantId,
        feature: KNOWLEDGE_USAGE_FEATURES.extraction,
        provider,
        model,
        inputTokens: usage.inputTokens,
      }
      await (book ? book.add(spent) : recordKnowledgeUsage(db, [spent]))
      return answers
    } catch (error) {
      // The kind of failure alone: a message could carry what was read.
      logger?.warn(
        { kind: error instanceof Error ? error.name : 'unknown', model },
        'decisions: no answer'
      )
      return null
    }
  }
}
