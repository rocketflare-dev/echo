/**
 * Asking the person before a tool that needs approval runs (`@rocketflare/shared/echo-tools`). The run
 * stops, its reply in the thread shows what it would do to the asker alone, and their answer resumes it.
 * The kit holds the question itself (`agent_run_interrupts`), found by the run and the tool call's id.
 */
import type { InterruptRequest } from '@rocketflare/kit-sdk/ai'
import { allTables, transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { type AnswerAsk, OWN_ADDRESS_WHY } from '@rocketflare/shared/echo-tools/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { REMEMBER_TOOL } from '@rocketflare/shared/remember/index'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import {
  type AlwaysTool,
  messagingChannels,
  messagingMessages,
  type StoredAsk,
} from '../../db/schema'
import { readableChannel } from '../access'
import { toMessage } from '../extras'
import { factsToShow } from '../facts/remember'
import { nudgeMessages } from '../nudges'
import { type Db, findMessage, inChannel, lockChannel, takeNext } from '../store'
import { type AskFacts, rememberAlways } from './always'
import { nudgeFromRun, type ReplyContext, readableQuestion } from './reply'

const m = messagingMessages
const VALUE_MAX = 500
const DETAILS_MAX = 20

const shown = (value: unknown) =>
  (typeof value === 'string' ? value : (JSON.stringify(value) ?? '')).slice(0, VALUE_MAX)

export function askOf({ key, spec }: InterruptRequest, facts: AskFacts): StoredAsk {
  const input = 'tool' in spec && spec.tool ? spec.tool.input : null
  const entries = input && typeof input === 'object' ? Object.entries(input) : []
  const service = spec.kind === 'choice' ? spec : null
  const approves = spec.kind === 'approval' ? spec.tool?.name : undefined
  const ownAddress = Boolean(approves && facts.ownAddress(approves, spec.message))
  // It would have run unasked but for what an app wrote: no offer to stop asking.
  const appWhy = approves && !ownAddress ? facts.appWhy(approves, input, spec.message) : undefined
  const always = approves && !appWhy ? facts.alwaysFor(approves) : undefined
  return {
    id: key,
    question: ownAddress
      ? 'May Echo open this page?'
      : [...new Set([service?.title, spec.message])].filter(Boolean).join('\n') ||
        'May Echo do this?',
    details:
      approves === REMEMBER_TOOL
        ? factsToShow(input)
        : entries.slice(0, DETAILS_MAX).map(([name, value]) => ({ name, value: shown(value) })),
    ...(ownAddress && { why: OWN_ADDRESS_WHY }),
    ...(appWhy && { why: appWhy }),
    ...(always && {
      always: always.own ? ('connection' as const) : ('account' as const),
      tool: always,
      ...(always.own?.warning && { alwaysWarning: always.own.warning }),
    }),
    ...(service && {
      choices: service.options.map(({ value, label }) => ({ value, label })),
      ...(service.rejectLabel && { decline: service.rejectLabel }),
    }),
  }
}

/** The reply now asks. Nothing is written once it has ended or been deleted. */
export async function showAsk(
  ctx: ReplyContext,
  channelId: string,
  questionId: string,
  runId: string,
  requests: InterruptRequest[],
  facts: AskFacts
): Promise<void> {
  const { tenantId } = ctx
  const channel = await transaction(ctx.db, async tx => {
    const [found] = await tx
      .select({
        id: messagingChannels.id,
        kind: messagingChannels.kind,
        isCommunity: messagingChannels.isCommunity,
      })
      .from(messagingChannels)
      .where(and(eq(messagingChannels.tenantId, tenantId), eq(messagingChannels.id, channelId)))
      .for('no key update')
    const question = found && (await readableQuestion(tx, tenantId, found, questionId))
    if (!question) return null
    const waiting = and(
      inChannel(tenantId, channelId),
      eq(m.echoQuestionId, questionId),
      inArray(m.echoState, ['thinking', 'asking']),
      isNull(m.deletedAt)
    )
    const [reply] = await tx.select({ id: m.id }).from(m).where(waiting)
    if (!reply) return null
    const [next] = await tx
      .update(messagingChannels)
      .set({ lastRev: sql`${messagingChannels.lastRev} + 1` })
      .where(and(eq(messagingChannels.tenantId, tenantId), eq(messagingChannels.id, channelId)))
      .returning({ rev: messagingChannels.lastRev })
    if (!next) return null
    const asks = requests.map(request => askOf(request, facts))
    await tx
      .update(m)
      .set({
        echoState: 'asking',
        echoAsk: { runId, asks },
        privateToUserId: question.askerId,
        rev: next.rev,
      })
      .where(waiting)
    return found
  })
  if (channel) await nudgeFromRun(ctx, channel)
}

async function interruptId(db: Db, tenantId: string, runId: string, key: string) {
  const { agentRunInterrupts: asked } = allTables(db)
  const [row] = await db
    .select({ id: asked.id, status: asked.status })
    .from(asked)
    .where(and(eq(asked.tenantId, tenantId), eq(asked.runId, runId), eq(asked.key, key)))
  return row
}

export async function answerAsk(
  ctx: RequestCtx,
  { askId, approve, choice, always }: AnswerAsk
): Promise<Message> {
  const channelId = ctx.uuid('id')
  await readableChannel(ctx, channelId)
  const messageId = ctx.uuid('messageId')
  const { message } = await findMessage(ctx.db, ctx, channelId, messageId)
  // Its person's alone: to anyone else, owners included, there is no ask here.
  if (message.privateToUserId !== ctx.userId) ctx.notFound('Message not found')
  const over = () => ctx.conflict('This is no longer waiting for an answer', 'ask_over')
  const { echoAsk } = message
  const ask = echoAsk?.asks.find(one => one.id === askId)
  if (message.echoState !== 'asking' || !ask) over()
  const { runId } = echoAsk as NonNullable<typeof echoAsk>
  const asked = await interruptId(ctx.db, ctx.tenantId, runId, askId)
  if (asked?.status !== 'pending') over()
  const choices = ask?.choices
  // An installed phone app that knows no choices sends none. Never guess between several.
  const picked = choices?.length === 1 && !choice ? choices[0]?.value : choice
  if (approve && choices && !choices.some(({ value }) => value === picked)) {
    ctx.conflict(
      'Choose one of the answers. If you see none, update Echo or answer in a browser.',
      'choose_one'
    )
  }

  if (approve && always) {
    if (!ask?.tool) ctx.conflict('This one is always asked about', 'not_always')
    // First, so that the run finds it when it goes on.
    await rememberAlways(ctx, (ask as { tool: AlwaysTool }).tool)
  }

  await ctx.answerAgentRun(runId, {
    interruptId: (asked as NonNullable<typeof asked>).id,
    status: approve ? 'resolved' : 'cancelled',
    ...(approve && choices && picked && { payload: { value: picked } }),
  })
  const channel = await transaction(ctx.db, async tx => {
    const locked = await lockChannel(tx, ctx, channelId)
    const now = (await findMessage(tx, ctx, channelId, messageId)).message
    // The run may already have answered, or asked something else.
    if (now.echoState !== 'asking' || !now.echoAsk?.asks.some(ask => ask.id === askId)) return null
    const asks = now.echoAsk.asks.filter(ask => ask.id !== askId)
    const { rev } = await takeNext(tx, ctx, channelId)
    await tx
      .update(m)
      .set(
        asks.length
          ? { rev, echoAsk: { runId, asks } }
          : { rev, echoState: 'thinking', echoAsk: null }
      )
      .where(and(inChannel(ctx.tenantId, channelId), eq(m.id, messageId)))
    return locked
  })
  if (channel) await nudgeMessages(ctx, channel)
  return toMessage(ctx.db, ctx, await findMessage(ctx.db, ctx, channelId, messageId))
}
