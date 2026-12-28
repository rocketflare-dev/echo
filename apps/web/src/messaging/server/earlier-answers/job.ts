/**
 * `messaging.earlier-answer`: look for an earlier answer to one message (`@rocketflare/shared/answered-before`).
 *
 * Whatever goes wrong, nothing is shown and it is not tried again: a question is worth answering now or not at all.
 * It keeps no trace either, since the search would note the question in one.
 */
import { tenantDatabase, transaction } from '@rocketflare/kit-sdk/db'
import { realtimeEvent } from '@rocketflare/kit-sdk/events'
import { type JobCtx, type JobHandler, jobCtx } from '@rocketflare/kit-sdk/jobs'
import { stepRealtime } from '@rocketflare/kit-sdk/realtime-step'
import { tenants, tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import {
  type EARLIER_ANSWER_JOB,
  EARLIER_ANSWERS_A_DAY,
  type EarlierAnswerPayload,
  MESSAGING_EARLIER_ANSWERS_ENTITY,
} from '@rocketflare/shared/answered-before/index'
import { and, count, eq, gt, isNull, sql } from 'drizzle-orm'
import { messagingChannels, messagingEarlierAnswers, messagingMessages } from '../../db/schema'
import { belongsToWorkspace } from '../access'
import { searcherFor } from '../echo/search'
import { readsPublicChannels } from '../guests/rules'
import { plainText } from '../search/text'
import { type Db, inChannel } from '../store'
import { earlierAnswersOn, unanswered } from './service'
import { chooseLine, settlesIt, wantsToKnow } from './steps'
import { earlierThreads } from './threads'

const TEXT_MAX = 2000

/**
 * The question as it stands, if an answer may still be shown: in a public channel, with no reply, its author here and no
 * guest, nothing shown for it before, both switches on, and their day's limit not reached.
 */
async function openQuestion(
  db: Db,
  tenantId: string,
  { channelId, messageId }: EarlierAnswerPayload
) {
  const m = messagingMessages
  const e = messagingEarlierAnswers
  const [question] = await db
    .select({
      userId: tenantUsers.userId,
      body: m.body,
      at: m.createdAt,
      channelName: messagingChannels.name,
    })
    .from(m)
    .innerJoin(
      messagingChannels,
      and(
        eq(messagingChannels.tenantId, m.tenantId),
        eq(messagingChannels.id, m.channelId),
        eq(messagingChannels.kind, 'public')
      )
    )
    .innerJoin(
      tenantUsers,
      and(
        eq(tenantUsers.tenantId, m.tenantId),
        eq(tenantUsers.userId, m.authorUserId),
        belongsToWorkspace,
        readsPublicChannels
      )
    )
    .leftJoin(e, and(eq(e.tenantId, m.tenantId), eq(e.messageId, m.id)))
    .where(
      and(
        inChannel(tenantId, channelId),
        eq(m.id, messageId),
        isNull(m.rootId),
        unanswered,
        isNull(e.messageId)
      )
    )
  if (!question || !(await earlierAnswersOn(db, tenantId, question.userId))) return null
  const [shown] = await db
    .select({ today: count() })
    .from(e)
    .where(
      and(
        eq(e.tenantId, tenantId),
        eq(e.userId, question.userId),
        gt(e.createdAt, sql`now() - interval '24 hours'`)
      )
    )
  return (shown?.today ?? 0) < EARLIER_ANSWERS_A_DAY ? question : null
}

async function lookForAnswer(ctx: JobCtx, tenantId: string, asked: EarlierAnswerPayload) {
  const { db, config, platform, logger, actor } = ctx
  const { clefIsThere, clefMaySpend } = await import('@rocketflare/kit-ai/decisions/clef-only')
  const asker = { db, config, platform, tenantId, logger }
  if (!clefIsThere(asker)) return
  const question = await openQuestion(db, tenantId, asked)
  if (!question || !(await clefMaySpend(asker))) return
  const { userId, body, at } = question
  const searcher = searcherFor({ db, config, platform, actor, tenantId, userId })
  const text = (await plainText(db, tenantId, [body], searcher, false))(body).slice(0, TEXT_MAX)
  if (!text) return

  if (!(await wantsToKnow(asker, text))) return
  const threads = await earlierThreads(searcher, { id: asked.messageId, text, at })
  const channel = `#${question.channelName}`
  const chosen = await chooseLine(asker, { channel, text, userId }, threads)
  if (!chosen || !(await settlesIt(asker, text, chosen))) return

  const shown = await transaction(db, async tx => {
    // One person's turns, so that two questions at once do not both take the day's last place.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`earlier-answer:${tenantId}:${userId}`}, 0))`
    )
    // Asked again: a reply, an edit or a switch may have come while the model was thinking.
    const still = await openQuestion(tx, tenantId, asked)
    if (still?.body !== body) return false
    const saved = await tx
      .insert(messagingEarlierAnswers)
      .values({
        tenantId,
        channelId: asked.channelId,
        messageId: asked.messageId,
        userId,
        answerChannelId: chosen.line.channelId,
        answerMessageId: chosen.line.messageId,
      })
      .onConflictDoNothing()
      .returning({ messageId: messagingEarlierAnswers.messageId })
    return saved.length > 0
  })
  if (shown)
    await stepRealtime(platform.realtime).sendToUser(
      userId,
      realtimeEvent('entity.changed', tenantId, { entity: MESSAGING_EARLIER_ANSWERS_ENTITY })
    )
}

/** The payload names no workspace, so the channel says which: every query after is that one's. */
export const handleEarlierAnswer: JobHandler<typeof EARLIER_ANSWER_JOB> = async (job, raw) => {
  const ctx = jobCtx(raw)
  try {
    const [channel] = await ctx.db
      .select({ tenantId: messagingChannels.tenantId })
      .from(messagingChannels)
      .innerJoin(
        tenants,
        and(eq(tenants.id, messagingChannels.tenantId), eq(tenants.status, 'active'))
      )
      .where(
        and(eq(messagingChannels.id, job.payload.channelId), eq(messagingChannels.kind, 'public'))
      )
    if (!channel) return
    const { tenantId } = channel
    await lookForAnswer({ ...ctx, db: tenantDatabase(ctx.db, tenantId) }, tenantId, job.payload)
  } catch (error) {
    // The kind of failure alone: a message could carry what was read.
    const kind = error instanceof Error ? error.name : 'unknown'
    ctx.logger.warn({ kind }, 'messaging: no earlier answer could be looked for')
  }
}
