/**
 * The run's end, written into the reply where the run did not write it itself, and notified. The kit's event carries ids and a status, so the run is
 * read by its id. Every settled run that did not answer ends the reply too.
 */
import { type EventHandler, eventCtx } from '@rocketflare/kit-sdk/emit'
import { agentRuns } from '@rocketflare/kit-sdk/schema-symbols'
import { ECHO_AGENT, echoInputSchema, echoOutputSchema } from '@rocketflare/shared/at-echo/index'
import { PUSH_MESSAGE_JOB } from '@rocketflare/shared/messaging/index'
import { and, eq, isNull } from 'drizzle-orm'
import { messagingMessages } from '../../db/schema'
import { sendsNotifications } from '../notifications/key'
import { type Db, inChannel } from '../store'
import { endReply, type Outcome } from './reply'
import { keepSpent } from './spent'

/** A cap met while the run was going: the kit keeps it only as the run's sentence. */
const SPENT = /daily spend cap|spend today has reached its cap/

function outcomeOf(run: { status: string; output: unknown; error: string | null }): Outcome {
  if (run.status === 'succeeded') {
    const answer = echoOutputSchema.safeParse(run.output)
    if (answer.success) return { kind: 'answer', answer: answer.data }
  }
  return { kind: SPENT.test(run.error ?? '') ? 'limit' : 'failed' }
}

async function answeredReply(
  ctx: { db: Db; tenantId: string },
  channelId: string,
  questionId: string
) {
  const m = messagingMessages
  const [reply] = await ctx.db
    .select({ id: m.id })
    .from(m)
    .where(
      and(
        inChannel(ctx.tenantId, channelId),
        eq(m.echoQuestionId, questionId),
        eq(m.echoState, 'answered'),
        isNull(m.deletedAt)
      )
    )
  return reply ? ({ id: reply.id, state: 'answered' } as const) : null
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
    // Usually the run has posted its answer itself, and there is nothing left to end.
    const ended =
      (await endReply(ctx, channelId, messageId, outcomeOf(run))) ??
      (await answeredReply(ctx, channelId, messageId))
    await keepSpent(ctx, channelId, messageId, event.payload.runId)
    // Told of the answer as of any message: in a direct message, or where all are notified.
    if (ended?.state === 'answered' && sendsNotifications(ctx.config))
      await ctx.enqueue({
        type: PUSH_MESSAGE_JOB,
        payload: { channelId, messageId: ended.id },
      })
  },
}
