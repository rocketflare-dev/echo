/** Keeps a job in the trace store, where owners and admins see that it ran. Only ids are noted. */
import type { JobHandler } from '@rocketflare/kit-sdk/jobs'
import { noopTracer, withAgentTrace } from '@rocketflare/kit-sdk/observability'

type JobContext = Parameters<JobHandler<'document.index'>>[1]

export const recordJob = <T>(
  { tracer = noopTracer }: Pick<JobContext, 'tracer'>,
  type: string,
  { tenantId, channelId }: { tenantId: string; channelId: string },
  run: () => Promise<T>
): Promise<T> =>
  withAgentTrace(
    type,
    {
      tracer,
      tenantId,
      kind: 'job',
      spanName: `invoke_workflow ${type}`,
      metadata: { channelId },
    },
    run
  )
