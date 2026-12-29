/** Whether earlier answers are on for a person, and what they say of one. */
import { transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import type { JudgeEarlierAnswer } from '@rocketflare/shared/answered-before/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { messagingEarlierAnswers, messagingMessages } from '../../db/schema'
import { refuseGuest } from '../guests/rules'
import { afterErase, eraseReportedMessage } from '../messages/service'
import { ownNoticing, workspaceNoticing } from '../noticing/settings'
import { type Db, inChannel } from '../store'
import { isAnswered } from './looking'

/** The workspace's switch, and the person's own. */
export async function earlierAnswersOn(db: Db, tenantId: string, userId: string): Promise<boolean> {
  if (!(await workspaceNoticing(db, tenantId)).earlierAnswers) return false
  return (await ownNoticing(db, tenantId, userId)).earlierAnswers
}

/** The asker's own alone: somebody else's is the 404 an absent one gives. One that did not help is deleted for everyone. */
export async function judgeEarlierAnswer(
  ctx: RequestCtx,
  { verdict }: JudgeEarlierAnswer
): Promise<void> {
  ctx.guard('read', MESSAGING_CHANNEL_SUBJECT)
  refuseGuest(ctx, 'Guests are given no earlier answers')
  const { tenantId, userId } = ctx
  const questionId = ctx.uuid('messageId')
  const e = messagingEarlierAnswers
  const erased = await transaction(ctx.db, async tx => {
    const [judged] = await tx
      .update(e)
      .set({ state: verdict })
      .where(
        and(eq(e.tenantId, tenantId), eq(e.messageId, questionId), eq(e.userId, userId), isAnswered)
      )
      .returning({ channelId: e.channelId })
    if (!judged) ctx.notFound('Earlier answer not found')
    if (verdict !== 'not_helpful') return null
    const [reply] = await tx
      .select({ id: messagingMessages.id })
      .from(messagingMessages)
      .where(
        and(inChannel(tenantId, judged.channelId), eq(messagingMessages.echoQuestionId, questionId))
      )
    // Theirs to delete, as every answer of Echo's is its asker's.
    return reply ? eraseReportedMessage(tx, ctx, judged.channelId, reply.id) : null
  })
  if (erased) await afterErase(ctx, erased)
}
