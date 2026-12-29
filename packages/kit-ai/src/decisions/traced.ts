/**
 * App edit (Echo): typed questions asked outside an agent run, as a span under the job's trace: `decide <engine>`, the model,
 * how many questions and what it read in tokens. Never what was asked or answered, which quotes people. Where a job opens
 * no trace, as for a private conversation, nothing is recorded.
 */
import type { DecisionRequest } from '@rocketflare/kit-contracts/ai/internal/decisions'
import { traceStep } from '@rocketflare/kit-core/observability/internal/context'
import { ATTR } from '@rocketflare/kit-core/observability/internal/genai-attributes'
import type { DecisionResult } from './types'

export const tracedAsk = (
  { provider, model }: { provider: string; model: string },
  request: DecisionRequest,
  ask: () => Promise<DecisionResult>
): Promise<DecisionResult> =>
  traceStep(
    {
      name: `decide ${provider}`,
      kind: 'llm',
      content: false,
      attributes: {
        [ATTR.provider]: provider,
        [ATTR.requestModel]: model,
        [ATTR.decisionQuestions]: Object.keys(request.questions).length,
      },
    },
    ask,
    ({ usage }) => ({
      attributes: {
        [ATTR.inputTokens]: usage.inputTokens,
        [ATTR.outputTokens]: usage.outputTokens,
      },
    })
  )
