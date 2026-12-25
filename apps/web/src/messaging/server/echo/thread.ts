/**
 * The question @echo was asked and the thread it stands in, read from the database as the asker may
 * read them now.
 */
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import type { AskEchoPayload } from '@rocketflare/shared/at-echo/index'
import { and, asc, desc, eq, isNull, ne, or, type SQL } from 'drizzle-orm'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { readableBy, type Searcher } from '../search/readable'
import { plainText } from '../search/text'

/** The thread's latest replies given to the model, beside its original message. */
const THREAD_MAX = 30

export interface ThreadMessage {
  author: string
  text: string
}

const columns = {
  id: messagingMessages.id,
  rootId: messagingMessages.rootId,
  body: messagingMessages.body,
  echoState: messagingMessages.echoState,
  author: users.name,
}

/** Null when the asker did not write it, it is deleted, or they may no longer read it. */
export async function readQuestion(
  reader: Pick<Searcher, 'db' | 'tenantId' | 'userId'>,
  { channelId, messageId }: AskEchoPayload
) {
  const { db, tenantId, userId } = reader
  const read = (where: SQL | undefined) =>
    db
      .select(columns)
      .from(messagingMessages)
      .innerJoin(messagingChannels, eq(messagingChannels.id, messagingMessages.channelId))
      .leftJoin(users, eq(users.id, messagingMessages.authorUserId))
      .where(and(eq(messagingMessages.tenantId, tenantId), where))
  const inChannel = and(
    eq(messagingMessages.channelId, channelId),
    isNull(messagingMessages.deletedAt),
    readableBy(reader)
  )
  const [question] = await read(
    and(inChannel, eq(messagingMessages.id, messageId), eq(messagingMessages.authorUserId, userId))
  ).limit(1)
  if (!question) return null

  const rootId = question.rootId ?? question.id
  // Echo's earlier answers are part of the thread; one still being written, or failed, says nothing.
  const said = and(
    inChannel,
    ne(messagingMessages.id, messageId),
    or(isNull(messagingMessages.echoState), eq(messagingMessages.echoState, 'answered'))
  )
  const [root, replies] = await Promise.all([
    read(and(said, eq(messagingMessages.id, rootId))).limit(1),
    read(and(said, eq(messagingMessages.rootId, rootId)))
      .orderBy(desc(messagingMessages.seq), asc(messagingMessages.id))
      .limit(THREAD_MAX),
  ])
  const rows = [...root, ...replies.reverse()]
  const asText = await plainText(db, tenantId, [question.body, ...rows.map(row => row.body)])
  return {
    text: asText(question.body),
    thread: rows.map(
      (row): ThreadMessage => ({
        author: row.echoState ? 'Echo' : (row.author ?? 'Someone'),
        text: asText(row.body),
      })
    ),
  }
}
