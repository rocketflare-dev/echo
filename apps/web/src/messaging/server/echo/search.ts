/**
 * The one thing @echo can look through (`@rocketflare/shared/at-echo`): public channels and the
 * conversation it was asked in, and of those only what the asker may read at the moment of the
 * search. Both are conditions of every query here, and the tool takes words alone, so nothing the
 * model or a message says can widen it. Echo's own messages and the question are left out.
 *
 * The hits are the app's message search (`../search/find-messages.ts`), by words and meaning,
 * narrowed to that reach.
 */
import type { AccessScope } from '@rocketflare/kit-sdk/access'
import type { Tool } from '@rocketflare/kit-sdk/ai'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import type { AskEchoPayload } from '@rocketflare/shared/at-echo/index'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { and, asc, eq, gt, inArray, isNull, lte, ne, or, type SQL, sql } from 'drizzle-orm'
import { z } from 'zod'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { findMessages } from '../search/find-messages'
import { readableBy, type Searcher } from '../search/readable'
import { plainText } from '../search/text'

export const SEARCH_TOOL = 'search_messages'
const HITS = 8
/** Messages returned around one hit: its thread's, and those said just after it in the channel. */
const AROUND = 4
const RESULTS_MAX = 30
const TEXT_MAX = 1000

/**
 * The asker as a search reads. A run is given no scope, so it is built here. That is safe because
 * messaging is a members-only unit: the kit asks the database for the reader's membership and
 * groups on every read and ignores `groupIds` and `bypass`, `domains` opens no other unit's
 * documents, and `readMessages` checks reach again for every row.
 */
export const searcherFor = (run: Omit<Searcher, 'scope'>): Searcher => ({
  ...run,
  scope: {
    tenantId: run.tenantId,
    userId: run.userId,
    groupIds: [],
    bypass: false,
    domains: [MESSAGING_ID],
  } satisfies AccessScope,
})

/** For a query joining `messaging_messages` to `messaging_channels`. */
const reach = (searcher: Searcher, { channelId, messageId }: AskEchoPayload) =>
  and(
    readableBy(searcher),
    or(eq(messagingChannels.kind, 'public'), eq(messagingChannels.id, channelId)),
    isNull(messagingMessages.deletedAt),
    isNull(messagingMessages.echoState),
    ne(messagingMessages.id, messageId)
  )

export async function searchReach(
  searcher: Searcher,
  asked: AskEchoPayload,
  query: string,
  signal: AbortSignal
) {
  if (!/[\p{L}\p{N}]/u.test(query)) return []
  // One more than wanted: the question itself may be among them, and `reach` leaves it out.
  const { found: matches } = await findMessages(searcher, {
    q: query,
    pool: HITS + 1,
    signal,
    within: { channelId: asked.channelId },
  })
  if (!matches.length) return []
  const read = (where: SQL | undefined, order: SQL[], limit: number) =>
    searcher.db
      .select({
        id: messagingMessages.id,
        channelId: messagingMessages.channelId,
        rootId: messagingMessages.rootId,
        seq: messagingMessages.seq,
        body: messagingMessages.body,
        createdAt: messagingMessages.createdAt,
        kind: messagingChannels.kind,
        channelName: messagingChannels.name,
        author: users.name,
      })
      .from(messagingMessages)
      .innerJoin(messagingChannels, eq(messagingChannels.id, messagingMessages.channelId))
      .leftJoin(users, eq(users.id, messagingMessages.authorUserId))
      .where(and(eq(messagingMessages.tenantId, searcher.tenantId), reach(searcher, asked), where))
      .orderBy(...order)
      .limit(limit)

  const ids = matches.map(match => match.id)
  const rows = await read(inArray(messagingMessages.id, ids), [], ids.length)
  // As the search ranked them.
  const hits = rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)).slice(0, HITS)
  // An answer is often said after the message holding the question's words, in other words.
  const around = await Promise.all(
    hits.map(hit => {
      const top = hit.rootId ?? hit.id
      const inThread = or(eq(messagingMessages.id, top), eq(messagingMessages.rootId, top))
      const after = hit.rootId
        ? undefined
        : and(
            isNull(messagingMessages.rootId),
            gt(messagingMessages.seq, hit.seq),
            lte(messagingMessages.seq, hit.seq + AROUND)
          )
      return read(
        and(eq(messagingMessages.channelId, hit.channelId), or(inThread, after)),
        [sql`abs(${messagingMessages.seq} - ${hit.seq})`, asc(messagingMessages.id)],
        AROUND
      )
    })
  )
  const found = [...new Map([...hits, ...around.flat()].map(row => [row.id, row])).values()].slice(
    0,
    RESULTS_MAX
  )
  const asText = await plainText(
    searcher.db,
    searcher.tenantId,
    found.map(row => row.body)
  )
  return found.map(row => ({
    id: row.id,
    in:
      row.channelId === asked.channelId
        ? 'this conversation'
        : `public channel #${row.channelName}`,
    thread: row.rootId ?? row.id,
    author: row.author ?? 'Someone',
    date: row.createdAt.toISOString().slice(0, 16),
    text: asText(row.body).slice(0, TEXT_MAX),
  }))
}

const searchInput = z.object({
  query: z.string().min(1).max(500).describe('What the messages you are looking for would say.'),
})

export function searchTool(searcher: Searcher, asked: AskEchoPayload, signal: AbortSignal): Tool {
  const tool: Tool<z.infer<typeof searchInput>> = {
    name: SEARCH_TOOL,
    description:
      'Search the messages of public channels and of this conversation by their words and meaning. Returns matching messages with those around them.',
    schema: searchInput,
    egress: false,
    handler: async ({ query }) =>
      JSON.stringify({ messages: await searchReach(searcher, asked, query, signal) }),
  }
  return tool as Tool
}
