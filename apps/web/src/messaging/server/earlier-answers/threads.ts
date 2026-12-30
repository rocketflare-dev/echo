/**
 * The earlier threads nearest to a question. The index only says which threads to look at; what they say, and whether the
 * asker may read it, is asked of the messages themselves.
 *
 * Public channels alone, even where the asker is in a private one: they may show the answer to the channel they asked in.
 */
import { searchKnowledge } from '@rocketflare/kit-sdk/knowledge'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import { THREAD_SOURCE_PREFIXES, threadSource } from '@rocketflare/shared/search/index'
import { and, eq, inArray, isNotNull, lt, lte, or, sql } from 'drizzle-orm'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { notEchoConversation } from '../echo/conversation'
import { mayBeShown } from '../noticing/shown'
import type { Searcher } from '../search/readable'
import { plainText } from '../search/text'

export const THREADS_MAX = 12
export const LINES_MAX = 10
const LINE_MAX = 300
const QUERY_MAX = 1000
/** The most the kit's search answers: a long thread takes several of these. */
const PASSAGES = 20

/** Where the words are read from when the answer is shown: a message, a kept fact, or a fact and the message it came from. */
export interface AnswerPlace {
  messageId?: string
  channelId?: string
  factId?: string
  /** The document a fact was read in, where people can open it. */
  documentId?: string
}
export interface EarlierLine {
  answer: AnswerPlace
  /** The day it was said, `2026-12-28`. */
  day: string
  /** `Ruth: 30 days from the invoice date`. */
  said: string
  /** Read for what the other lines are about, and never the answer. */
  context?: true
}
export interface EarlierThread {
  channel: string
  /** A recorded decision that holds. */
  decided?: true
  lines: EarlierLine[]
}

export const dayOf = (at: Date) => at.toISOString().slice(0, 10)
export const asSaid = (author: string | null, text: string) =>
  `${author?.trim() || 'Someone'}: ${text.length > LINE_MAX ? `${text.slice(0, LINE_MAX - 1)}…` : text}`

/** The threads' first messages and latest replies, up to `LINES_MAX` of each, as the asker may read them now. */
async function readLines(searcher: Searcher, threads: string[], before: Date) {
  const m = messagingMessages
  const threadId = sql<string>`coalesce(${m.rootId}, ${m.id})`
  const ranked = searcher.db
    .select({
      id: m.id,
      threadId: threadId.as('thread_id'),
      channelId: m.channelId,
      channelName: sql<string | null>`${messagingChannels.name}`.as('channel_name'),
      authorId: m.authorUserId,
      author: sql<string | null>`${users.name}`.as('author'),
      body: m.body,
      at: m.createdAt,
      seq: m.seq,
      isReply: sql<boolean>`${isNotNull(m.rootId)}`.as('is_reply'),
      place:
        sql<number>`row_number() over (partition by ${threadId} order by ${m.rootId} is not null, ${m.seq} desc)`.as(
          'place'
        ),
    })
    .from(m)
    .innerJoin(
      messagingChannels,
      and(eq(messagingChannels.tenantId, m.tenantId), eq(messagingChannels.id, m.channelId))
    )
    .leftJoin(users, eq(users.id, m.authorUserId))
    .where(
      and(
        eq(m.tenantId, searcher.tenantId),
        or(inArray(m.id, threads), inArray(m.rootId, threads)),
        eq(messagingChannels.kind, 'public'),
        lt(m.createdAt, before),
        // As with facts: the workspace is answered with its own people's words.
        eq(m.byGuest, false),
        mayBeShown(searcher)
      )
    )
    .as('ranked')
  return searcher.db
    .select()
    .from(ranked)
    .where(lte(ranked.place, LINES_MAX))
    .orderBy(ranked.isReply, ranked.seq)
}

/**
 * A question nobody has answered. It answers nothing, and one asked again and again would fill the places of what does:
 * Echo's own replies are not among the lines, so a question only Echo answered is one too.
 */
export const isOnlyAsked = (lines: EarlierLine[]) =>
  lines.length === 1 && !!lines[0]?.said.endsWith('?')

export async function earlierThreads(
  searcher: Searcher,
  question: { id: string; text: string; at: Date }
): Promise<EarlierThread[]> {
  const { db, tenantId } = searcher
  const open = await db
    .select({ id: messagingChannels.id })
    .from(messagingChannels)
    .where(
      and(
        eq(messagingChannels.tenantId, tenantId),
        eq(messagingChannels.kind, 'public'),
        notEchoConversation()
      )
    )
  // An empty list would narrow nothing.
  if (!open.length) return []
  // By words and meaning. What the reranker finds far off stays: the steps after this one judge that better.
  const { hits } = await searchKnowledge(searcher, {
    query: question.text.slice(0, QUERY_MAX),
    limit: PASSAGES,
    filters: {
      sourcePrefixes: THREAD_SOURCE_PREFIXES,
      sources: open.map(channel => threadSource(channel.id)),
    },
  })
  const nearest = [...new Set(hits.flatMap(hit => hit.externalId ?? []))].filter(
    id => id !== question.id
  )
  if (!nearest.length) return []
  const found = await readLines(searcher, nearest, question.at)
  const asText = await plainText(
    db,
    tenantId,
    found.map(row => row.body),
    searcher,
    false
  )
  const threads = new Map<string, EarlierThread>()
  for (const row of found) {
    const text = asText(row.body).split(/\s+/).join(' ')
    if (!text) continue
    const thread = threads.get(row.threadId) ?? { channel: `#${row.channelName}`, lines: [] }
    threads.set(row.threadId, thread)
    thread.lines.push({
      answer: { messageId: row.id, channelId: row.channelId },
      day: dayOf(row.at),
      said: asSaid(row.author, text),
    })
  }
  return nearest
    .flatMap(id => threads.get(id) ?? [])
    .filter(({ lines }) => !isOnlyAsked(lines))
    .slice(0, THREADS_MAX)
}
