/**
 * The question Echo was asked and the thread it stands in, read from the database as the asker may
 * read them now.
 */
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import type { AskEchoPayload } from '@rocketflare/shared/at-echo/index'
import { and, asc, desc, eq, exists, isNull, ne, or, type SQL, sql } from 'drizzle-orm'
import { messagingApps, messagingChannels, messagingMessages } from '../../db/schema'
import { earlierQuotes } from '../earlier-answers/quotes'
import { isNoGuest } from '../guests/rules'
import { readableBy, type Searcher } from '../search/readable'
import { plainText } from '../search/text'
import { appOfMessage } from '../store'
import { aboutIdOf } from './about'
import { isEchoConversation } from './conversation'
import { type AppWords, appWords, asGuest, plainAppName } from './from-apps'

/** The thread's latest replies given to the model, beside its original message. */
const THREAD_MAX = 30

export interface ThreadMessage {
  author: string
  text: string
}

const columns = {
  id: messagingMessages.id,
  rootId: messagingMessages.rootId,
  seq: messagingMessages.seq,
  body: messagingMessages.body,
  echoAboutId: messagingMessages.echoAboutId,
  echoState: messagingMessages.echoState,
  echoApps: messagingMessages.echoApps,
  echoQuestionId: messagingMessages.echoQuestionId,
  deletedAt: messagingMessages.deletedAt,
  privateToUserId: messagingMessages.privateToUserId,
  author: users.name,
  app: messagingApps.name,
  byGuest: messagingMessages.byGuest,
  kind: messagingChannels.kind,
  dmKey: messagingChannels.dmKey,
  echoContext: messagingChannels.echoContext,
}

/** Null when the asker did not write it, it is deleted, they may no longer read it, or they are a guest. */
export async function readQuestion(
  reader: Pick<Searcher, 'db' | 'tenantId' | 'userId'>,
  { channelId, messageId }: AskEchoPayload,
  /** How an app's words are given, and counted. */
  apps: AppWords = appWords()
) {
  const { db, tenantId, userId } = reader
  const read = (where: SQL | undefined) =>
    db
      .select(columns)
      .from(messagingMessages)
      .innerJoin(messagingChannels, eq(messagingChannels.id, messagingMessages.channelId))
      .leftJoin(users, eq(users.id, messagingMessages.authorUserId))
      .leftJoin(messagingApps, appOfMessage)
      .where(and(eq(messagingMessages.tenantId, tenantId), where))
  const inChannel = and(
    eq(messagingMessages.channelId, channelId),
    isNull(messagingMessages.deletedAt),
    readableBy(reader)
  )
  const notGuest = exists(
    db
      .select({ one: sql`1` })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, userId), isNoGuest))
  )
  const [question] = await read(
    and(
      inChannel,
      eq(messagingMessages.id, messageId),
      eq(messagingMessages.authorUserId, userId),
      notGuest
    )
  ).limit(1)
  if (!question) return null

  const rootId = question.rootId ?? question.id
  // Echo's earlier answers are part of the thread; one still being written, or failed, says nothing.
  const said = and(
    inChannel,
    ne(messagingMessages.id, messageId),
    or(isNull(messagingMessages.echoState), eq(messagingMessages.echoState, 'answered')),
    // Somebody else's private answer is not the asker's to have read out.
    or(isNull(messagingMessages.privateToUserId), eq(messagingMessages.privateToUserId, userId))
  )
  const aboutId = await aboutIdOf(db, tenantId, { ...question, channelId, userId })
  const [root, replies, [about]] = await Promise.all([
    read(and(said, eq(messagingMessages.id, rootId))).limit(1),
    read(and(said, eq(messagingMessages.rootId, rootId)))
      .orderBy(desc(messagingMessages.seq), asc(messagingMessages.id))
      .limit(THREAD_MAX),
    // By itself, or a long thread would leave it out.
    aboutId ? read(and(said, eq(messagingMessages.id, aboutId))).limit(1) : [],
  ])
  const inThread = [...root, ...replies.reverse()]
  const quotes = await earlierQuotes(reader, inThread)
  const rows = inThread.map(row => ({
    ...row,
    body: quotes.get(row.echoQuestionId ?? '')?.body ?? row.body,
  }))
  const asText = await plainText(db, tenantId, [
    question.body,
    ...(about ? [about.body] : []),
    ...rows.map(row => row.body),
  ])
  const asRead = (row: (typeof rows)[number]): ThreadMessage => {
    const text = asText(row.body)
    if (row.app !== null) {
      const name = plainAppName(row.app)
      return { author: `${name} (an app)`, text: apps.wrap([name], text) }
    }
    if (row.byGuest && row.kind === 'public') {
      const name = asGuest(row.author)
      return { author: name, text: apps.wrap([name], text) }
    }
    if (!row.echoState) return { author: row.author ?? 'Someone', text }
    // Its answer may repeat what it read in an app's message.
    return { author: 'Echo', text: row.echoApps ? apps.wrap(row.echoApps, text) : text }
  }
  return {
    /** Asked in the person's own conversation with Echo. */
    own: isEchoConversation(question),
    text: asText(question.body),
    /** What the channel's people want Echo to know here: empty when they wrote nothing. */
    channelContext: question.echoContext,
    /** What a follow-up is about: the thread's first message. Null where the question is it. */
    first: question.rootId && root[0] ? asText(root[0].body) : null,
    /** Some of what is given here is the asker's alone, so the answer to it is too. */
    private: [...rows, ...(about ? [about] : [])].some(row => row.privateToUserId !== null),
    /** The one message it was asked about, while that is still there. */
    about: about ? asRead(about) : null,
    /** Its words alone, to search with. */
    aboutText: about ? asText(about.body) : null,
    thread: rows.map(asRead),
  }
}
