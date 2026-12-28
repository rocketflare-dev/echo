/**
 * The earlier answers a person is shown, and what they say of one. A row holds ids alone and is its asker's: every query
 * names `userId`, and whether both messages may still be shown is asked on every read.
 */
import { nudgeUsers, realtimeEvent } from '@rocketflare/kit-sdk/events'
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import {
  type EarlierAnswers,
  type JudgeEarlierAnswer,
  MESSAGING_EARLIER_ANSWERS_ENTITY,
} from '@rocketflare/shared/answered-before/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm'
import { messagingChannels, messagingEarlierAnswers, messagingMessages } from '../../db/schema'
import { readableChannel } from '../access'
import { refuseGuest } from '../guests/rules'
import { ownNoticing, workspaceNoticing } from '../noticing/settings'
import { shownMessages } from '../noticing/shown'
import type { Db } from '../store'

const SHOWN_MAX = 50
const FOR_GUESTS = 'Guests are shown no earlier answers'

const e = messagingEarlierAnswers
const m = messagingMessages

/** For a query with the question in its `from`: there, and nobody has replied. */
export const unanswered = and(isNull(m.deletedAt), isNull(m.echoState), eq(m.replyCount, 0))

/** The workspace's switch, and the person's own. */
export async function earlierAnswersOn(db: Db, tenantId: string, userId: string): Promise<boolean> {
  if (!(await workspaceNoticing(db, tenantId)).earlierAnswers) return false
  return (await ownNoticing(db, tenantId, userId)).earlierAnswers
}

export async function listEarlierAnswers(
  ctx: PersonCtx,
  channelId: string
): Promise<EarlierAnswers> {
  await readableChannel(ctx, channelId)
  refuseGuest(ctx, FOR_GUESTS)
  const { db, tenantId, userId } = ctx
  if (!(await earlierAnswersOn(db, tenantId, userId))) return { items: [] }
  const found = await db
    .select({ messageId: e.messageId, answerId: e.answerMessageId })
    .from(e)
    .innerJoin(
      m,
      and(eq(m.tenantId, e.tenantId), eq(m.channelId, e.channelId), eq(m.id, e.messageId))
    )
    // The answer's channel, which may have been made private since.
    .innerJoin(
      messagingChannels,
      and(
        eq(messagingChannels.tenantId, e.tenantId),
        eq(messagingChannels.id, e.answerChannelId),
        eq(messagingChannels.kind, 'public')
      )
    )
    .where(
      and(
        eq(e.tenantId, tenantId),
        eq(e.channelId, channelId),
        eq(e.userId, userId),
        eq(e.state, 'shown'),
        unanswered,
        gt(m.createdAt, sql`now() - interval '7 days'`)
      )
    )
    .orderBy(desc(m.seq))
    .limit(SHOWN_MAX)
  const shown = await shownMessages(
    ctx,
    found.flatMap(one => [one.messageId, one.answerId])
  )
  return {
    items: found.flatMap(({ messageId, answerId }) => {
      const answer = shown.get(answerId)
      if (!answer || !shown.has(messageId)) return []
      const { id, ...rest } = answer
      return [{ messageId, answer: { ...rest, messageId: id } }]
    }),
  }
}

/** Whatever is said of it, it goes. Somebody else's is the 404 an absent one gives. */
export async function judgeEarlierAnswer(
  ctx: RequestCtx,
  { verdict }: JudgeEarlierAnswer
): Promise<void> {
  ctx.guard('read', MESSAGING_CHANNEL_SUBJECT)
  refuseGuest(ctx, FOR_GUESTS)
  const { tenantId, userId } = ctx
  const [judged] = await ctx.db
    .update(e)
    .set({ state: verdict })
    .where(
      and(eq(e.tenantId, tenantId), eq(e.messageId, ctx.uuid('messageId')), eq(e.userId, userId))
    )
    .returning({ messageId: e.messageId })
  if (!judged) ctx.notFound('Earlier answer not found')
  // Their other tabs.
  nudgeUsers(
    ctx.realtime,
    [userId],
    realtimeEvent('entity.changed', tenantId, { entity: MESSAGING_EARLIER_ANSWERS_ENTITY })
  )
}
