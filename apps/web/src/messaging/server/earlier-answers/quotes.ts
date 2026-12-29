/**
 * What an earlier answer says to one reader. The reply keeps the ids and never the words, so everything that could have
 * changed since is asked on every read: a deleted message, a channel made private, somebody this reader blocked.
 */
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  ANSWERED_BEFORE,
  answeredBefore,
  answeredByFact,
} from '@rocketflare/shared/answered-before/index'
import type { Kept } from '@rocketflare/shared/remember/index'
import { and, eq, inArray } from 'drizzle-orm'
import {
  type MessagingMessageRow,
  messagingChannels,
  messagingEarlierAnswers,
  messagingMessages,
} from '../../db/schema'
import { workspaceReach } from '../echo/documents'
import { mayBeShown, shortened } from '../noticing/shown'
import { plainText } from '../search/text'
import { kitFacts, readableKey } from './facts'
import { isAnswered } from './looking'

const e = messagingEarlierAnswers
const m = messagingMessages

export interface Quote {
  body: string
  /** What a kept fact is about, for a link to where it is corrected. */
  about?: Kept
  /** The reader asked, and has not said whether it helped. */
  mayJudge: boolean
}

type Reply = Pick<MessagingMessageRow, 'echoState' | 'echoQuestionId' | 'rootId' | 'deletedAt'>

/** An answer to a thread's first message, which every earlier answer is. No query is sent for another. */
const mayBeOne = (reply: Reply) =>
  reply.echoState === 'answered' && reply.echoQuestionId === reply.rootId && !reply.deletedAt

/** By the question's id. A reply of Echo's that is absent here is an answer of another kind. */
export async function earlierQuotes(
  ctx: Pick<PersonCtx, 'db' | 'tenantId' | 'userId'>,
  replies: readonly Reply[]
): Promise<Map<string, Quote>> {
  const questionIds = replies.flatMap(reply =>
    mayBeOne(reply) && reply.echoQuestionId ? [reply.echoQuestionId] : []
  )
  if (!questionIds.length) return new Map()
  const { db, tenantId, userId } = ctx
  const found = await db
    .select({
      questionId: e.messageId,
      askerId: e.userId,
      state: e.state,
      messageId: e.answerMessageId,
      factId: e.answerFactId,
      words: e.answerWords,
      lookedAt: e.createdAt,
      editedAt: m.editedAt,
      body: m.body,
      at: m.createdAt,
      name: users.name,
    })
    .from(e)
    .leftJoin(
      messagingChannels,
      and(
        eq(messagingChannels.tenantId, e.tenantId),
        eq(messagingChannels.id, e.answerChannelId),
        // It may have been made private since.
        eq(messagingChannels.kind, 'public')
      )
    )
    .leftJoin(
      m,
      and(eq(m.channelId, messagingChannels.id), eq(m.id, e.answerMessageId), mayBeShown(ctx))
    )
    .leftJoin(users, eq(users.id, m.authorUserId))
    .where(and(eq(e.tenantId, tenantId), inArray(e.messageId, questionIds), isAnswered))
  const factIds = found.flatMap(one => one.factId ?? [])
  const [asText, facts] = await Promise.all([
    plainText(
      db,
      tenantId,
      found.flatMap(one => one.body ?? []),
      ctx,
      false
    ),
    factIds.length
      ? kitFacts().then(kit => kit.factsById(db, workspaceReach(tenantId), factIds))
      : [],
  ])
  const factOf = new Map(facts.map(fact => [fact.id, fact]))
  return new Map(
    found.map(one => {
      const { questionId, askerId, state, messageId, factId, body, at, name } = one
      const said = body && at ? { name, at, text: shortened(asText(body)) } : undefined
      const kept = factOf.get(factId ?? '')
      // Its message is not this reader's to see, or somebody said the fact is not right: then neither is shown.
      const hidden = (messageId && !said) || kept?.state === 'rejected'
      const mayJudge = askerId === userId && state === 'shown'
      if (hidden || !(said || kept)) return [questionId, { body: ANSWERED_BEFORE, mayJudge }]
      // Edited since it was put into words, the message may say something else.
      const words = one.editedAt && one.editedAt > one.lookedAt ? null : one.words
      if (!kept) return [questionId, { body: said ? answeredBefore(said, words) : '', mayJudge }]
      const { about, key, valueText, quote } = kept
      const fact = { about: about.name, key: readableKey(key), value: valueText }
      return [
        questionId,
        {
          body: answeredByFact(fact, said ?? { quote: shortened(quote) }, words),
          about,
          mayJudge,
        },
      ]
    })
  )
}
