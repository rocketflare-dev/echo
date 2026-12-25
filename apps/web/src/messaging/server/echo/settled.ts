/**
 * The run's end, written into the reply. The kit's event carries ids and a status, so the run is
 * read by its id. Every settled run that did not answer ends the reply too.
 */
import { type EventHandler, eventCtx } from '@rocketflare/kit-sdk/emit'
import { agentRuns } from '@rocketflare/kit-sdk/schema-symbols'
import { ECHO_AGENT, echoInputSchema, echoOutputSchema } from '@rocketflare/shared/at-echo/index'
import { PUSH_MESSAGE_JOB } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { pushKey } from '../notifications/key'
import { endReply, type Outcome } from './reply'

/** A cap met while the run was going: the kit keeps it only as the run's sentence. */
const SPENT = /daily spend cap|spend today has reached its cap/

function outcomeOf(run: { status: string; output: unknown; error: string | null }): Outcome {
  if (run.status === 'succeeded') {
    const answer = echoOutputSchema.safeParse(run.output)
    if (answer.success) return { kind: 'answer', answer: answer.data }
  }
  return { kind: SPENT.test(run.error ?? '') ? 'limit' : 'failed' }
}

export const echoRunSettled: EventHandler<'kit.agent-run.settled'> = {
  event: 'kit.agent-run.settled',
  name: 'echo-reply',
  async handle(event, context) {
    if (event.payload.agentKey !== ECHO_AGENT) return
    const ctx = eventCtx(context)
    const [run] = await ctx.db
      .select({
        status: agentRuns.status,
        input: agentRuns.input,
        output: agentRuns.output,
        error: agentRuns.error,
      })
      .from(agentRuns)
      .where(and(eq(agentRuns.tenantId, ctx.tenantId), eq(agentRuns.id, event.payload.runId)))
    const asked = echoInputSchema.safeParse(run?.input)
    if (!run || !asked.success) return
    const { channelId, messageId } = asked.data
    const ended = await endReply(ctx, channelId, messageId, outcomeOf(run))
    // Told of the answer as of any message: in a direct message, or where all are notified.
    if (ended?.state === 'answered' && pushKey(ctx.config))
      await ctx.enqueue({
        type: PUSH_MESSAGE_JOB,
        payload: { channelId, messageId: ended.id },
      })
  },
}
