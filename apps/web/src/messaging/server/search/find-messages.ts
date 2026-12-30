/**
 * Messages by their words and meaning. The index says which threads hold a passage like the query;
 * the messages themselves say which one it was, whether it is still there and whether the caller may
 * read it. So nothing here rests on the index being up to date.
 *
 * Threads the index is behind on are read directly, by their words. That covers a message sent a
 * moment ago, one from before search existed, and a workspace with no embeddings provider: the
 * `MARKED_MAX` threads changed last, which is what fits in the palette's 1.5 seconds.
 */
import { rows } from '@rocketflare/kit-sdk/db'
import { type SearchKnowledgeHit, searchKnowledge } from '@rocketflare/kit-sdk/knowledge'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import { THREAD_SOURCE_PREFIXES, threadSource } from '@rocketflare/shared/search/index'
import { and, eq, type SQL, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingApps,
  messagingChannels,
  messagingMentions,
  messagingMessages,
} from '../../db/schema'
import { shownKind } from '../community/open'
import { askedReach, notEchoConversation } from '../echo/conversation'
import { readableBy, type Searcher, searcherIsIn } from './readable'
import { plainText } from './text'

/** The most the kit's search answers. */
const PASSAGES = 20
/**
 * A search by meaning always answers its nearest passages, near or not, and in a chat of short
 * messages most are noise. So one that shares no word with the query counts only when the reranker,
 * which reads the two together, finds it more relevant than not (its scores run from 0 to 1). With
 * no reranker nothing says how near it is, and it is left out.
 */
const RELEVANT = 0.5
const BY_MEANING_MAX = 3
const MARKED_MAX = 10_000
const ROWS_MAX = 200
const WORDS_MAX = 32
const RRF_K = 60

export interface FoundMessage {
  id: string
  channelId: string
  rootId: string | null
  seq: number
  text: string
  author: string | null
  channel: Pick<MessagingChannelRow, 'kind' | 'name'>
  /** False: by meaning alone. */
  byWords: boolean
}

/** Any word of the query, as the kit's own search asks: more of them, and closer, rank first. */
function wordsQuery(q: string): SQL {
  const words = [...new Set(q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].slice(0, WORDS_MAX)
  // `plainto_tsquery` adds what is one word to Postgres and several here: an address, a link.
  return sql`(to_tsquery('english', ${words.join(' | ')}) || plainto_tsquery('english', ${q}))`
}

const TOKEN = '<@(channel|[0-9a-f-]{36})>'

/** The reach of a question asked in this conversation (`askedReach`), not the caller's own. */
export interface Within {
  channelId: string
}

/** For a query with `messaging_channels` in its `from`. A conversation with Echo is never searched. */
const inReach = (ctx: Searcher, within: Within | undefined) =>
  and(readableBy(ctx), within ? askedReach(ctx, within.channelId) : notEchoConversation())

/** The message rows of due and hit threads that say it, or (`passages`) that a passage holds. */
async function readMessages(
  ctx: Searcher,
  q: string,
  threads: string[],
  passages: { rootId: string; text: string }[],
  within: Within | undefined
) {
  const hit = threads.length
    ? sql`union select m.id, m.channel_id from ${messagingMessages} m
        where m.tenant_id = ${ctx.tenantId} and m.root_id is null
          and m.id in (${sql.join(
            threads.map(id => sql`${id}::uuid`),
            sql`, `
          )})`
    : sql``
  // By meaning alone, no word tells which message it was: any the passage holds, compared by their
  // text before the first mention, which the passage has as a name.
  const start = sql`left(btrim(split_part(regexp_replace(s.body, ${`^(\\s*${TOKEN})+`}, ''), '<@', 1)), 80)`
  const held = passages.length
    ? sql`(${start} <> '' and (${sql.join(
        passages.map(
          p => sql`(s.thread_id = ${p.rootId}::uuid and position(${start} in ${p.text}::text) > 0)`
        ),
        sql` or `
      )}))`
    : sql`false`
  return rows<{
    id: string
    channel_id: string
    root_id: string | null
    seq: string
    body: string
    thread_id: string
    kind: MessagingChannelRow['kind']
    is_community: boolean
    channel_name: string | null
    author: string | null
    by_words: boolean
  }>(
    await ctx.db.execute(sql`
      with marked as (
        (select m.id, m.channel_id from ${messagingMessages} m
          join ${messagingChannels} on ${messagingChannels.id} = m.channel_id
          where m.tenant_id = ${ctx.tenantId} and m.root_id is null and m.index_due_rev is not null
            and ${inReach(ctx, within)}
          order by m.updated_at desc limit ${MARKED_MAX})
        -- A community channel is indexed for its members alone, so the index gives a colleague who has not
        -- joined nothing of it: its threads are read directly, by their words.
        union
        (select m.id, m.channel_id from ${messagingMessages} m
          join ${messagingChannels} on ${messagingChannels.id} = m.channel_id
          where m.tenant_id = ${ctx.tenantId} and m.root_id is null
            and ${messagingChannels.isCommunity} and not ${searcherIsIn(ctx)}
            and ${inReach(ctx, within)}
          order by m.updated_at desc limit ${MARKED_MAX})
        ${hit}
      ),
      threads as (
        select marked.id, marked.channel_id, ${messagingChannels.kind} as kind,
          ${messagingChannels.isCommunity} as is_community, ${messagingChannels.name} as channel_name
        from marked join ${messagingChannels} on ${messagingChannels.id} = marked.channel_id
        where ${inReach(ctx, within)}
      ),
      said as (
        select t.id as thread_id, t.kind, t.is_community, t.channel_name, m.id, m.channel_id, m.root_id, m.seq,
          m.body, m.author_user_id, m.app_id, m.created_at
        from threads t join ${messagingMessages} m
          on m.tenant_id = ${ctx.tenantId} and m.channel_id = t.channel_id and m.id = t.id
        where m.deleted_at is null
        union all
        select t.id, t.kind, t.is_community, t.channel_name, m.id, m.channel_id, m.root_id, m.seq,
          m.body, m.author_user_id, m.app_id, m.created_at
        from threads t join ${messagingMessages} m
          on m.tenant_id = ${ctx.tenantId} and m.channel_id = t.channel_id and m.root_id = t.id
        -- Echo's own messages are never found.
        where m.deleted_at is null and m.echo_state is null
      )
      select s.id, s.channel_id, s.root_id, s.seq, s.body, s.thread_id, s.kind, s.is_community, s.channel_name,
        coalesce(${users.name}, ap.name) as author, w.words @@ query.words as by_words
      from said s
      cross join (select ${wordsQuery(q)} as words) query
      cross join lateral (
        select to_tsvector('english', regexp_replace(s.body, ${TOKEN}, ' ', 'g') ||
          case when s.body like '%<@%' then coalesce((
            select ' ' || string_agg(u.name, ' ') from ${messagingMentions} mm
            join ${users} u on u.id = mm.user_id
            where mm.tenant_id = ${ctx.tenantId} and mm.message_id = s.id and not mm.via_channel
          ), '') else '' end) as words
        offset 0
      ) w
      left join ${users} on ${eq(users.id, sql`s.author_user_id`)}
      left join ${messagingApps} ap on ap.tenant_id = ${ctx.tenantId} and ap.id = s.app_id
      where w.words @@ query.words or ${held}
      order by by_words desc, ts_rank_cd(w.words, query.words) desc,
        case when w.words @@ query.words then 0 else length(s.body) end desc,
        s.created_at desc, s.id
      limit ${ROWS_MAX}`)
  )
}

export async function findMessages(
  ctx: Searcher,
  { q, pool, signal, within }: { q: string; pool: number; signal: AbortSignal; within?: Within }
): Promise<{ found: FoundMessage[]; semantic: 'used' | 'unavailable' }> {
  // The index is narrowed too, so passages from elsewhere take none of its places.
  const sources = within
    ? (
        await ctx.db
          .select({ id: messagingChannels.id })
          .from(messagingChannels)
          .where(inReach(ctx, within))
      ).map(channel => threadSource(channel.id))
    : undefined
  // An empty list would narrow nothing.
  if (sources && !sources.length) return { found: [], semantic: 'unavailable' }
  const { hits, semantic } = await searchKnowledge(
    // As the person themselves: an admin's sight of every document would fill the list with
    // passages of channels they are not in, which are then dropped.
    { ...ctx, scope: { ...ctx.scope, bypass: false } },
    {
      query: q,
      limit: PASSAGES,
      filters: { sourcePrefixes: THREAD_SOURCE_PREFIXES, ...(sources && { sources }) },
      signal,
    }
  )
  // Each thread once, at its best passage.
  const threads = new Map<string, SearchKnowledgeHit & { place: number }>()
  for (const hit of hits) {
    if (hit.externalId && !threads.has(hit.externalId))
      threads.set(hit.externalId, { ...hit, place: threads.size + 1 })
  }
  const byMeaning = [...threads]
    .filter(([, hit]) => hit.lexicalRank === null && (hit.rerankScore ?? 0) >= RELEVANT)
    .slice(0, BY_MEANING_MAX)
  const found = await readMessages(
    ctx,
    q,
    [...threads.keys()],
    byMeaning.map(([rootId, { text }]) => ({ rootId, text })),
    within
  )

  const worded = found.filter(row => row.by_words)
  const hasWords = new Set(worded.map(row => row.thread_id))
  // The longest message of such a passage carries most of its meaning, and comes first.
  const meant = byMeaning.flatMap(([rootId]) =>
    hasWords.has(rootId) ? [] : (found.find(row => row.thread_id === rootId) ?? [])
  )
  const score = (threadId: string, place: number) => {
    const thread = threads.get(threadId)
    return 1 / (RRF_K + place) + (thread ? 1 / (RRF_K + thread.place) : 0)
  }
  const ranked = [
    ...worded
      .map((row, i) => ({ row, byWords: true, score: score(row.thread_id, i + 1) }))
      .sort((a, b) => b.score - a.score),
    ...meant.map(row => ({ row, byWords: false })),
  ].slice(0, pool)

  const asText = await plainText(
    ctx.db,
    ctx.tenantId,
    ranked.map(({ row }) => row.body),
    ctx
  )
  return {
    semantic,
    found: ranked.map(({ row, byWords }) => ({
      id: row.id,
      channelId: row.channel_id,
      rootId: row.root_id,
      seq: Number(row.seq),
      text: asText(row.body),
      author: row.author,
      channel: {
        kind: shownKind({ kind: row.kind, isCommunity: row.is_community }),
        name: row.channel_name,
      },
      byWords,
    })),
  }
}
