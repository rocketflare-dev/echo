/**
 * What an answer cost, kept on the reply once its run has ended: only then is every model call counted. It is written
 * once, so an event delivered twice changes nothing, and reading a channel asks nothing of the runs.
 */
import { allTables, transaction } from '@rocketflare/kit-sdk/db'
import type { Spent } from '@rocketflare/shared/at-echo/index'
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { inChannel } from '../store'
import { nudgeFromRun, type ReplyContext } from './reply'

/** What the run has spent so far; null before its first call. */
export async function spentBy(
  { db, tenantId }: Pick<ReplyContext, 'db' | 'tenantId'>,
  runId: string
): Promise<Spent | null> {
  const { aiUsage: u } = allTables(db)
  const [sum] = await db
    .select({
      tokens: sql<string>`coalesce(sum(${u.inputTokens} + ${u.outputTokens} + ${u.cacheReadTokens} + ${u.cacheWriteTokens}), 0)`,
      // Null when no call of it has a known price, which is not the same as free.
      cost: sql<string | null>`sum(${u.costMicrocents})`,
    })
    .from(u)
    .where(and(eq(u.tenantId, tenantId), eq(u.agentRunId, runId)))
  const tokens = Number(sum?.tokens ?? 0)
  if (!tokens) return null
  return { tokens, costMicrocents: sum?.cost == null ? null : Number(sum.cost) }
}

export async function keepSpent(
  ctx: ReplyContext,
  channelId: string,
  questionId: string,
  runId: string
): Promise<void> {
  const { db, tenantId } = ctx
  const echoSpent = await spentBy(ctx, runId)
  if (!echoSpent) return

  const c = messagingChannels
  const m = messagingMessages
  const channel = await transaction(db, async tx => {
    const reply = and(
      inChannel(tenantId, channelId),
      eq(m.echoQuestionId, questionId),
      isNotNull(m.echoState),
      isNull(m.echoSpent),
      isNull(m.deletedAt)
    )
    // The channel first, as everything that writes a message does.
    const [held] = await tx
      .select({ id: c.id, kind: c.kind, isCommunity: c.isCommunity })
      .from(c)
      .where(and(eq(c.tenantId, tenantId), eq(c.id, channelId)))
      .for('no key update')
    if (!held || !(await tx.select({ id: m.id }).from(m).where(reply)).length) return null
    const [next] = await tx
      .update(c)
      .set({ lastRev: sql`${c.lastRev} + 1` })
      .where(and(eq(c.tenantId, tenantId), eq(c.id, channelId)))
      .returning({ rev: c.lastRev })
    if (!next) return null
    await tx.update(m).set({ echoSpent, rev: next.rev }).where(reply)
    return held
  })
  if (channel) await nudgeFromRun(ctx, channel)
}
