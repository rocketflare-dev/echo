/**
 * `messaging.earlier-answer`: the look at one message as it is sent. Is it a decision to suggest (`../decisions/noticed.ts`), and is
 * it a question that was answered before (`@rocketflare/shared/answered-before`)?
 *
 * Whatever goes wrong, nothing is said and it is not tried again: a question is worth answering now or not at all.
 * Its trace says that it looked and what it called, never the question (`recordJob`).
 */
import { tenantDatabase } from '@rocketflare/kit-sdk/db'
import { type JobCtx, type JobHandler, jobCtx } from '@rocketflare/kit-sdk/jobs'
import { tenants, tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import {
  EARLIER_ANSWER_JOB,
  type EarlierAnswerPayload,
} from '@rocketflare/shared/answered-before/index'
import { PUSH_MESSAGE_JOB } from '@rocketflare/shared/messaging/index'
import { and, count, eq, gt, isNull, or, sql } from 'drizzle-orm'
import { messagingChannels, messagingEarlierAnswers, messagingMessages } from '../../db/schema'
import { belongsToWorkspace } from '../access'
import { type JobOutcome, recordJob } from '../background/record'
import { suggestDecision, undecided } from '../decisions/noticed'
import { echoIsOn } from '../echo/ask'
import { searcherFor } from '../echo/search'
import { hasGuest, isNoGuest } from '../guests/rules'
import { workspaceNoticing } from '../noticing/settings'
import { sendsNotifications } from '../notifications/key'
import { plainText } from '../search/text'
import { type Db, inChannel } from '../store'
import { withDecisions } from './decisions'
import { earlierFacts } from './facts'
import { isAnswered, isLooking, replyWithEarlier, startLooking, stopLooking } from './looking'
import { earlierAnswersOn } from './service'
import { bestOf, chooseLines, firstLook, settlesIt } from './steps'
import { earlierThreads } from './threads'
import { answerInWords } from './words'

const TEXT_MAX = 2000

/**
 * The question as it stands, if an answer may still be given: in a public channel, with no reply, its author here and no
 * guest, none given for it before, both switches on, and their day's limit not reached.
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
        isNoGuest
      )
    )
    .leftJoin(e, and(eq(e.tenantId, m.tenantId), eq(e.messageId, m.id)))
    .where(
      and(
        inChannel(tenantId, channelId),
        eq(m.id, messageId),
        isNull(m.rootId),
        isNull(m.deletedAt),
        isNull(m.echoState),
        isNull(m.appId),
        eq(m.replyCount, 0),
        // None yet, or one being looked for.
        or(isNull(e.messageId), isLooking)
      )
    )
  if (!question || !(await earlierAnswersOn(db, tenantId, question.userId))) return null
  // It would tell a guest what was said in channels they are not in.
  if (await hasGuest({ db, tenantId }, channelId)) return null
  const [shown] = await db
    .select({ today: count() })
    .from(e)
    .where(
      and(
        eq(e.tenantId, tenantId),
        eq(e.userId, question.userId),
        isAnswered,
        gt(e.createdAt, sql`now() - interval '24 hours'`)
      )
    )
  const { answersADay } = await workspaceNoticing(db, tenantId)
  return (shown?.today ?? 0) < answersADay ? question : null
}

/** Loaded where it is used: a unit may not import it as its module loads. */
const decisions = () => import('@rocketflare/kit-ai/decisions/workspace')
type KnowledgeUsageBook = ReturnType<Awaited<ReturnType<typeof decisions>>['knowledgeUsageBook']>

/** `edited`: the question was changed while Echo looked, so what it found is for other words. */
async function lookForAnswer(
  ctx: JobCtx & { tenantId: string },
  asked: EarlierAnswerPayload,
  say: (outcome: JobOutcome) => void,
  book: KnowledgeUsageBook
): Promise<'done' | 'edited'> {
  const { db, config, platform, logger, actor, tenantId } = ctx
  const [question, message] = await Promise.all([
    asked.decisionOnly
      ? null
      : openQuestion(db, tenantId, asked).then(async one =>
          one && (await echoIsOn(ctx)) ? one : null
        ),
    undecided(db, tenantId, asked),
  ])
  if (!question && !message) return 'done'
  const { workspaceDecider } = await decisions()
  const decide = await workspaceDecider({ db, config, platform, tenantId, logger, book })
  if (!decide) return 'done'
  const look = { asks: !!question, decides: !!message }
  if (!question) {
    if (message && (await firstLook(decide, message, look)).decides)
      if (await suggestDecision(ctx, decide, asked.channelId, message)) say({ decisions: 1 })
    return 'done'
  }
  const { userId, body, at } = question
  const searcher = searcherFor({ db, config, platform, actor, tenantId, userId })
  const text = (await plainText(db, tenantId, [body], searcher, false))(body).slice(0, TEXT_MAX)
  if (!text) return 'done'

  // Most messages end here, and nobody sees that they were looked at.
  const first = await firstLook(
    decide,
    { from: message?.from, text, before: message?.before ?? [] },
    look
  )
  if (message && first.decides)
    if (await suggestDecision(ctx, decide, asked.channelId, message)) say({ decisions: 1 })
  if (!first.asks) return 'done'
  if (!(await startLooking(ctx, asked, userId))) return 'done'
  let replyId: string | null = null
  try {
    const [{ answerSureness }, facts, threads] = await Promise.all([
      workspaceNoticing(db, tenantId),
      earlierFacts(ctx, searcher, { id: asked.messageId, text }),
      earlierThreads(searcher, { id: asked.messageId, text, at }),
    ])
    const channel = `#${question.channelName}`
    const earlier = await withDecisions(searcher, { channelId: asked.channelId, at }, [
      ...facts,
      ...threads,
    ])
    const likely = await chooseLines(decide, { channel, text }, earlier)
    const settled = await Promise.all(
      likely.map(one => settlesIt(decide, text, one, answerSureness))
    )
    const chosen = bestOf(likely.filter((_, i) => settled[i]))
    const verdict = chosen && settled[likely.indexOf(chosen)]
    if (chosen && verdict) {
      const words = await answerInWords(ctx, decide, { text, verdict }, chosen)
      replyId = await replyWithEarlier(
        ctx,
        asked,
        { userId, answer: chosen.line.answer, words },
        // Asked again: a reply, an edit or a switch may have come while the model was thinking.
        async tx => (await openQuestion(tx, tenantId, asked))?.body === body
      )
    }
  } finally {
    if (!replyId) await stopLooking(ctx, asked)
  }
  if (!replyId) {
    const now = await openQuestion(db, tenantId, asked)
    return now && now.body !== body ? 'edited' : 'done'
  }
  // Told of it as of any answer of Echo's.
  if (sendsNotifications(config))
    await ctx.enqueue({
      type: PUSH_MESSAGE_JOB,
      payload: { channelId: asked.channelId, messageId: replyId },
    })
  return 'done'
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
    const here = { ...ctx, tenantId, db: tenantDatabase(ctx.db, tenantId) }
    // Once more for an edit, and no more: somebody still writing has not asked yet.
    const { channelId } = job.payload
    await recordJob(raw, EARLIER_ANSWER_JOB, { tenantId, channelId }, async say => {
      const { knowledgeUsageBook } = await decisions()
      const book = knowledgeUsageBook(here.db)
      try {
        if ((await lookForAnswer(here, job.payload, say, book)) === 'edited')
          await lookForAnswer(here, job.payload, say, book)
      } finally {
        await book.close()
      }
    })
  } catch (error) {
    // The kind of failure alone: a message could carry what was read.
    const kind = error instanceof Error ? error.name : 'unknown'
    ctx.logger.warn({ kind }, 'messaging: no earlier answer could be looked for')
  }
}
