/**
 * Keeps a job in the trace store, where owners and admins see that it ran, what it called, how long that took and what
 * failed. Never what was read, asked or answered: nothing below it records content, whatever the setting. A private
 * conversation's job is kept without saying which conversation.
 */
import type { JobHandler } from '@rocketflare/kit-sdk/jobs'
import { noopTracer, withAgentTrace } from '@rocketflare/kit-sdk/observability'

type JobContext = Parameters<JobHandler<'document.index'>>[1]

/** What a job says of itself, for the list of background work. Numbers and switches only, never words. */
export interface JobOutcome {
  /** How many decisions it suggested. */
  decisions?: number
  /** It read nothing yet, and looks again by itself. */
  later?: boolean
}

export const recordJob = <T>(
  { tracer = noopTracer }: Pick<JobContext, 'tracer'>,
  type: string,
  { tenantId, channelId }: { tenantId: string; channelId?: string },
  run: (say: (outcome: JobOutcome) => void) => Promise<T>
): Promise<T> =>
  withAgentTrace(
    type,
    {
      tracer,
      tenantId,
      kind: 'job',
      spanName: `invoke_workflow ${type}`,
      content: false,
      metadata: { channelId },
    },
    trace =>
      run(({ decisions, later }) =>
        trace.setAttributes({
          ...(decisions !== undefined && { 'rocketflare.decisions': decisions }),
          ...(later && { 'rocketflare.later': true }),
        })
      )
  )
