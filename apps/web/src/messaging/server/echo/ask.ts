/**
 * Whether a message just sent asks Echo (`@rocketflare/shared/at-echo`), and the reply saved for it
 * at once, `thinking`. All of it runs in the send's transaction, under the channel's lock.
 */
import { DomainUnavailableError } from '@rocketflare/kit-sdk/auth'
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { splitMentions } from '@rocketflare/shared/mentions/index'
import { and, desc, eq, gt, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import { assertEchoOn } from '../../../ask-echo/public'
import { messagingEarlierAnswers, messagingMessages } from '../../db/schema'
import { isGuest } from '../guests/rules'
import { mentionsIn } from '../mentions/parse'
import { type Db, inChannel } from '../store'
import { addThreadMembers } from '../threads/members'

export const mentionsEcho = (body: string) => splitMentions(body).some(part => part.kind === 'echo')

const mentionsNobody = (body: string) => {
  const { people, channel } = mentionsIn(body)
  return !people.length && !channel
}

export async function echoIsOn(ctx: Parameters<typeof assertEchoOn>[0]): Promise<boolean> {
  try {
    await assertEchoOn(ctx)
    return true
  } catch (err) {
    if (err instanceof DomainUnavailableError) return false
    throw err
  }
}

/** Could this message ask Echo? Only then is the switch read. */
export const mayAskEcho = (body: string, rootId: string | undefined) =>
  mentionsEcho(body) || (Boolean(rootId) && mentionsNobody(body))

/**
 * A reply with no mention asks again when the sender asked what Echo last answered in the thread,
 * and nobody but the two of them has posted since.
 */
async function isFollowUp(
  tx: Db,
  ctx: PersonCtx,
  channelId: string,
  rootId: string,
  seq: number
): Promise<boolean> {
  const m = messagingMessages
  const e = messagingEarlierAnswers
  const inThread = and(inChannel(ctx.tenantId, channelId), eq(m.rootId, rootId))
  const [last] = await tx
    .select({ seq: m.seq, questionId: m.echoQuestionId })
    .from(m)
    .where(and(inThread, isNotNull(m.echoState), isNull(m.deletedAt)))
    .orderBy(desc(m.seq))
    .limit(1)
  if (!last?.questionId) return false
  const [[question], [other]] = await Promise.all([
    tx
      .select({ askerId: m.authorUserId, notAsked: e.messageId })
      .from(m)
      // An earlier answer, which Echo gave by itself: a word of thanks under it asks nothing.
      .leftJoin(e, and(eq(e.tenantId, m.tenantId), eq(e.messageId, m.id)))
      .where(and(inChannel(ctx.tenantId, channelId), eq(m.id, last.questionId))),
    tx
      .select({ id: m.id })
      .from(m)
      .where(
        and(
          inThread,
          gt(m.seq, last.seq),
          lt(m.seq, seq),
          isNull(m.echoState),
          sql`${m.authorUserId} is distinct from ${ctx.userId}`
        )
      )
      .limit(1),
  ])
  return question?.askerId === ctx.userId && !question.notAsked && !other
}

/**
 * `rootId` and `seq` are the sent message's own: a reply in a thread, or in the channel itself. A guest
 * never asks: theirs is an ordinary message, whatever it names.
 */
export async function asksEcho(
  tx: Db,
  ctx: PersonCtx,
  channelId: string,
  { body, rootId, seq }: { body: string; rootId: string | null; seq: number }
): Promise<boolean> {
  if (isGuest(ctx)) return false
  if (mentionsEcho(body)) return true
  if (!rootId || !mentionsNobody(body)) return false
  return isFollowUp(tx, ctx, channelId, rootId, seq)
}

/** `place` is the reply's, already taken in the thread. The asker is in the thread, to be told. */
export async function postThinking(
  tx: Db,
  ctx: PersonCtx,
  channelId: string,
  { rootId, questionId, named }: { rootId: string; questionId: string; named: string[] },
  place: { seq: number; rev: number }
): Promise<void> {
  await tx.insert(messagingMessages).values({
    tenantId: ctx.tenantId,
    channelId,
    clientId: crypto.randomUUID(),
    rootId,
    ...place,
    body: '',
    echoState: 'thinking',
    echoQuestionId: questionId,
  })
  // Nobody already in the thread has their reading moved.
  await addThreadMembers(tx, ctx, channelId, rootId, [ctx.userId, ...named], 0)
}
