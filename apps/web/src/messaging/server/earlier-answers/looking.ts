/**
 * What the channel sees of the look for an earlier answer: Echo's eyes on the question, and then its reply or nothing.
 * It runs where there is no request, so each step takes the channel first, as every writer does.
 *
 * A row with no answer yet is a look that is going on (`reactionsOf` draws it).
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import {
  ANSWERED_BEFORE,
  type EarlierAnswerPayload,
  LOOKING_MINUTES,
} from '@rocketflare/shared/answered-before/index'
import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { messagingChannels, messagingEarlierAnswers, messagingMessages } from '../../db/schema'
import { nudgeFromRun, type ReplyContext } from '../echo/reply'
import { takeReply } from '../messages/service'
import { type Db, inChannel } from '../store'
import { addThreadMembers } from '../threads/members'
import type { AnswerPlace } from './threads'

const e = messagingEarlierAnswers
const m = messagingMessages

/** A row with neither is a look that is going on. */
export const isAnswered = or(isNotNull(e.answerMessageId), isNotNull(e.answerFactId))
export const isLooking = and(isNull(e.answerMessageId), isNull(e.answerFactId))

const itsRow = (tenantId: string, questionId: string) =>
  and(eq(e.tenantId, tenantId), eq(e.messageId, questionId), isLooking)

/** The channel, held to the end of the transaction, with its next `rev`. `null`: gone, or public no more. */
async function takeRev(tx: Db, tenantId: string, channelId: string) {
  const [taken] = await tx
    .update(messagingChannels)
    .set({ lastRev: sql`${messagingChannels.lastRev} + 1` })
    .where(
      and(
        eq(messagingChannels.tenantId, tenantId),
        eq(messagingChannels.id, channelId),
        eq(messagingChannels.kind, 'public')
      )
    )
    .returning({
      id: messagingChannels.id,
      kind: messagingChannels.kind,
      isCommunity: messagingChannels.isCommunity,
      rev: messagingChannels.lastRev,
    })
  return taken ?? null
}

const touch = (
  tx: Db,
  tenantId: string,
  { channelId, messageId }: EarlierAnswerPayload,
  rev: number
) =>
  tx
    .update(m)
    .set({ rev })
    .where(and(inChannel(tenantId, channelId), eq(m.id, messageId), isNull(m.deletedAt)))
    .returning({ id: m.id })

/** `false`: the question is gone, or another run is looking already. */
export async function startLooking(
  ctx: ReplyContext,
  asked: EarlierAnswerPayload,
  userId: string
): Promise<boolean> {
  const { tenantId } = ctx
  const channel = await transaction(ctx.db, async tx => {
    const taken = await takeRev(tx, tenantId, asked.channelId)
    if (!taken || !(await touch(tx, tenantId, asked, taken.rev)).length) return null
    const begun = await tx
      .insert(e)
      .values({ tenantId, ...asked, userId })
      .onConflictDoUpdate({
        target: [e.tenantId, e.messageId],
        set: { createdAt: sql`now()` },
        setWhere: and(
          isLooking,
          sql`${e.createdAt} < now() - make_interval(mins => ${LOOKING_MINUTES})`
        ),
      })
      .returning({ messageId: e.messageId })
    return begun.length ? taken : null
  })
  if (channel) await nudgeFromRun(ctx, channel)
  return channel !== null
}

/** Nothing was found: the eyes go, and nothing says there was a look. */
export async function stopLooking(ctx: ReplyContext, asked: EarlierAnswerPayload): Promise<void> {
  const { tenantId } = ctx
  const channel = await transaction(ctx.db, async tx => {
    const taken = await takeRev(tx, tenantId, asked.channelId)
    await tx.delete(e).where(itsRow(tenantId, asked.messageId))
    if (taken) await touch(tx, tenantId, asked, taken.rev)
    return taken
  })
  if (channel) await nudgeFromRun(ctx, channel)
}

/**
 * Echo's reply in the question's thread. `stillOpen` is asked with the channel held, so nobody's own reply slips in before
 * it. The id of the reply, or `null`.
 */
export async function replyWithEarlier(
  ctx: ReplyContext,
  asked: EarlierAnswerPayload,
  { userId, answer, words }: { userId: string; answer: AnswerPlace; words: string | null },
  stillOpen: (tx: Db) => Promise<boolean>
): Promise<string | null> {
  const { tenantId } = ctx
  const { channelId, messageId } = asked
  const posted = await transaction(ctx.db, async tx => {
    // One person's turns, so that two questions at once do not both take the day's last place.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`earlier-answer:${tenantId}:${userId}`}, 0))`
    )
    const channel = await takeRev(tx, tenantId, channelId)
    if (!channel || !(await stillOpen(tx))) return null
    const kept = await tx
      .update(e)
      .set({
        answerChannelId: answer.channelId,
        answerMessageId: answer.messageId,
        answerFactId: answer.factId,
        answerWords: words,
      })
      .where(itsRow(tenantId, messageId))
      .returning({ messageId: e.messageId })
    if (!kept.length) return null
    const { rev } = channel
    const root = await takeReply(tx, { tenantId }, channelId, messageId, { rev, due: false })
    if (!root) throw new Error('earlier answer: the question takes no reply')
    const [reply] = await tx
      .insert(m)
      .values({
        tenantId,
        channelId,
        clientId: crypto.randomUUID(),
        rootId: messageId,
        seq: root.lastReplySeq,
        rev,
        // The words are added for each reader (`quotes.ts`).
        body: ANSWERED_BEFORE,
        echoState: 'answered',
        echoQuestionId: messageId,
        echoSourceIds: [answer.messageId, answer.documentId].filter(id => id !== undefined),
      })
      .returning({ id: m.id })
    await addThreadMembers(tx, { tenantId }, channelId, messageId, [userId], 0)
    return reply ? { channel, id: reply.id } : null
  })
  if (!posted) return null
  await nudgeFromRun(ctx, posted.channel)
  return posted.id
}
