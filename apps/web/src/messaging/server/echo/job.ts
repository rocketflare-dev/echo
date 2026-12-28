/**
 * Starting the run that answers one question. The send starts it itself, once it has answered
 * (`startEcho`); `messaging.ask-echo` is the fallback when that fails for a reason that may pass.
 * Safe to do twice. A limit reached or Echo switched off ends the reply and is not retried.
 */
import { tenantDatabase } from '@rocketflare/kit-sdk/db'
import { ApiError } from '@rocketflare/kit-sdk/errors'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { type JobHandler, jobCtx } from '@rocketflare/kit-sdk/jobs'
import { ASK_ECHO_JOB, type AskEchoPayload, ECHO_AGENT } from '@rocketflare/shared/at-echo/index'
import { and, eq, isNull } from 'drizzle-orm'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { isGuest } from '../guests/rules'
import { inChannel } from '../store'
import { echoIsOn } from './ask'
import { endReply, type Outcome, readableQuestion } from './reply'

/** How a run that could not be started is told to the asker. */
export function refusal(err: unknown): Outcome {
  if (err instanceof ApiError && err.code === 'ai_budget_exceeded') return { kind: 'limit' }
  if (err instanceof ApiError && err.code === 'domain_unavailable') return { kind: 'off' }
  return { kind: 'failed' }
}

/** One run a message, in its own slot: a second question in a thread never gets the first's run. */
const runOf = ({ channelId, messageId, rootId, timeZone }: AskEchoPayload) => ({
  agentKey: ECHO_AGENT as typeof ECHO_AGENT,
  input: { channelId, messageId, ...(rootId && { rootId }), ...(timeZone && { timeZone }) },
  concurrencyKey: messageId,
})

/** Call after the send's commit, from `ctx.defer`: the person does not wait for it. */
export async function startEcho(ctx: RequestCtx, asked: AskEchoPayload): Promise<void> {
  const { channelId, messageId } = asked
  // `asksEcho` saves no reply for a guest. Their own conversation with Echo does not ask it.
  if (isGuest(ctx)) return void (await endReply(ctx, channelId, messageId, { kind: 'unreadable' }))
  try {
    await ctx.startAgentRun({
      ...runOf(asked),
      idempotencyKey: `echo:${messageId}`,
    })
  } catch (err) {
    ctx.logger.warn({ err, messageId }, 'messaging: @echo could not be started by the send')
    const outcome = refusal(err)
    if (outcome.kind !== 'failed') return void (await endReply(ctx, channelId, messageId, outcome))
    try {
      await ctx.enqueue({
        type: ASK_ECHO_JOB,
        payload: asked,
      })
    } catch (queueErr) {
      ctx.logger.warn({ err: queueErr, messageId }, 'messaging: @echo could not be queued')
      await endReply(ctx, channelId, messageId, { kind: 'failed' })
    }
  }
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
      ...runOf(job.payload),
      triggeredBy: question.askerId,
      // As the send's start is stored (`ctx.startAgentRun` keys it to the person).
      idempotencyKey: `user:${question.askerId}:echo:${messageId}`,
    })
  } catch (err) {
    ctx.logger.warn({ err, messageId }, 'messaging: @echo could not be started')
    await end(refusal(err))
  }
}
