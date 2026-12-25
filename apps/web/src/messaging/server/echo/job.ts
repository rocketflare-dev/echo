/**
 * `messaging.ask-echo`: start the run that answers one question. Safe to run twice. A refusal ends
 * the reply and is not retried: a limit reached stays reached.
 */
import { tenantDatabase } from '@rocketflare/kit-sdk/db'
import { ApiError } from '@rocketflare/kit-sdk/errors'
import { type JobHandler, jobCtx } from '@rocketflare/kit-sdk/jobs'
import { type ASK_ECHO_JOB, ECHO_AGENT } from '@rocketflare/shared/at-echo/index'
import { and, eq, isNull } from 'drizzle-orm'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { inChannel } from '../store'
import { echoIsOn } from './ask'
import { endReply, type Outcome, readableQuestion } from './reply'

/** How a run that could not be started is told to the asker. */
export function refusal(err: unknown): Outcome {
  if (err instanceof ApiError && err.code === 'ai_budget_exceeded') return { kind: 'limit' }
  if (err instanceof ApiError && err.code === 'domain_unavailable') return { kind: 'off' }
  return { kind: 'failed' }
}

export const handleAskEcho: JobHandler<typeof ASK_ECHO_JOB> = async (job, raw) => {
  const base = jobCtx(raw)
  const { channelId, messageId } = job.payload
  // A person's stamp names the workspace; an API key's send may not, so the channel says.
  const stamped = job.actor?.kind === 'person' ? job.actor.tenantId : null
  const [found] = stamped
    ? [{ tenantId: stamped }]
    : await base.db
        .select({ tenantId: messagingChannels.tenantId })
        .from(messagingChannels)
        .where(eq(messagingChannels.id, channelId))
  if (!found?.tenantId) return
  const { tenantId } = found
  const ctx = { ...base, tenantId, db: tenantDatabase(base.db, tenantId) }

  const m = messagingMessages
  const [waiting] = await ctx.db
    .select({ kind: messagingChannels.kind })
    .from(m)
    .innerJoin(
      messagingChannels,
      and(eq(messagingChannels.tenantId, m.tenantId), eq(messagingChannels.id, m.channelId))
    )
    .where(
      and(
        inChannel(tenantId, channelId),
        eq(m.echoQuestionId, messageId),
        eq(m.echoState, 'thinking'),
        isNull(m.deletedAt)
      )
    )
  if (!waiting) return

  const end = (outcome: Outcome) => endReply(ctx, channelId, messageId, outcome)
  if (!(await echoIsOn(ctx))) return void (await end({ kind: 'off' }))
  const channel = { id: channelId, kind: waiting.kind }
  const question = await readableQuestion(ctx.db, tenantId, channel, messageId)
  if (!question) return void (await end({ kind: 'unreadable' }))

  try {
    await base.startAgentRun({
      tenantId,
      agentKey: ECHO_AGENT,
      input: { channelId, messageId },
      triggeredBy: question.askerId,
      idempotencyKey: `echo:${messageId}`,
      // Its own slot: a second question in a thread is never answered by the first one's run.
      concurrencyKey: messageId,
    })
  } catch (err) {
    ctx.logger.warn({ err, messageId }, 'messaging: @echo could not be started')
    await end(refusal(err))
  }
}
