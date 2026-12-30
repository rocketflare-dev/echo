/**
 * What Echo can look through: messages, and the decisions people recorded in them (`@rocketflare/shared/at-echo`): public channels and the
 * conversation it was asked in (that one alone where a guest is in it), or, asked in the person's own
 * conversation with it, all they read;
 * only ever what the asker may read at the moment of the search. Which of the two is asked of the
 * database by every query here (`askedReach`), and the tool takes words alone, so nothing the model
 * or a message says can widen it. Echo's own messages and conversations, and the question, are left
 * out.
 *
 * The hits are the app's message search (`../search/find-messages.ts`), by words and meaning,
 * narrowed to that reach.
 */
import type { AccessScope } from '@rocketflare/kit-sdk/access'
import type { Tool } from '@rocketflare/kit-sdk/ai'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import type { AskEchoPayload } from '@rocketflare/shared/at-echo/index'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  lte,
  ne,
  not,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { z } from 'zod'
import {
  messagingApps,
  messagingChannels,
  messagingDecisions,
  messagingMessages,
} from '../../db/schema'
import { hasBlocked } from '../blocking/rules'
import { holdsNow, type Recorded, recordedIn } from '../decisions/standing'
import { findMessages } from '../search/find-messages'
import { readableBy, type Searcher } from '../search/readable'
import { plainText } from '../search/text'
import { appOfMessage } from '../store'
import { askedReach } from './conversation'
import { type AppWords, appWords, asGuest, plainAppName } from './from-apps'

export const SEARCH_TOOL = 'search_messages'
const HITS = 8
/** Messages returned around one hit: its thread's, and those said just after it in the channel. */
// Small, since every result is read by the model before it answers.
const AROUND = 3
const RESULTS_MAX = 18
const TEXT_MAX = 600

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
const reach = (searcher: Searcher, { channelId, messageId }: AskEchoPayload, alone: boolean) =>
  and(
    readableBy(searcher),
    askedReach(searcher, channelId, alone || undefined),
    isNull(messagingMessages.deletedAt),
    isNull(messagingMessages.echoState),
    ne(messagingMessages.id, messageId)
  )

/** Reads messages of that reach, and no other. */
const readerOf =
  (searcher: Searcher, asked: AskEchoPayload, alone: boolean) =>
  (where: SQL | undefined, order: SQL[], limit: number) =>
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
        app: messagingApps.name,
        byGuest: messagingMessages.byGuest,
      })
      .from(messagingMessages)
      .innerJoin(messagingChannels, eq(messagingChannels.id, messagingMessages.channelId))
      .leftJoin(users, eq(users.id, messagingMessages.authorUserId))
      .leftJoin(messagingApps, appOfMessage)
      .where(
        and(eq(messagingMessages.tenantId, searcher.tenantId), reach(searcher, asked, alone), where)
      )
      .orderBy(...order)
      .limit(limit)
type Row = Awaited<ReturnType<ReturnType<typeof readerOf>>>[number]

const placeOf = (row: { kind: string; channelName: string | null }) =>
  row.kind === 'public'
    ? `public channel #${row.channelName}`
    : row.kind === 'private'
      ? `private channel ${row.channelName}`
      : 'a direct message'

export async function searchReach(
  searcher: Searcher,
  asked: AskEchoPayload,
  query: string,
  signal: AbortSignal,
  /** A guest reads the answer (`askedReach`). */
  alone = false,
  /** How an app's words are given, and counted. */
  apps: AppWords = appWords()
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
  const read = readerOf(searcher, asked, alone)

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
  const near = [...new Map([...hits, ...around.flat()].map(row => [row.id, row])).values()].slice(
    0,
    RESULTS_MAX
  )
  const recorded = await recordedIn(
    searcher.db,
    searcher.tenantId,
    near.map(row => row.channelId)
  )
  // What holds in the place of a replaced decision, though the search did not find it.
  const missing = near.flatMap(row => {
    const by = recorded.get(row.id)?.replacedBy
    return by && !near.some(one => one.id === by) ? [by] : []
  })
  const later = missing.length
    ? await read(and(inArray(messagingMessages.id, missing), notBlocked(searcher)), [], RESULTS_MAX)
    : []
  return asResults(searcher, asked, [...near, ...later], recorded, apps)
}

const notBlocked = ({ db, tenantId, userId }: Searcher) =>
  not(hasBlocked(db, tenantId, userId, messagingMessages.authorUserId))

async function asResults(
  searcher: Searcher,
  asked: AskEchoPayload,
  found: Row[],
  recorded: ReadonlyMap<string, Recorded>,
  apps: AppWords
) {
  const asText = await plainText(
    searcher.db,
    searcher.tenantId,
    found.map(row => row.body)
  )
  const given = new Set(found.map(row => row.id))
  return found.map(row => {
    const decision = recorded.get(row.id)
    const by = decision?.replacedBy
    // Everything of an app's message that carries its words, the decision's own included.
    const app = row.app === null ? null : plainAppName(row.app)
    const guest = row.byGuest && row.kind === 'public' ? asGuest(row.author) : null
    const outside = app ?? guest
    const words = (text: string) => (outside ? apps.wrap([outside], text) : text)
    return {
      id: row.id,
      in: row.channelId === asked.channelId ? 'this conversation' : placeOf(row),
      thread: row.rootId ?? row.id,
      author: app ? `${app} (an app)` : (guest ?? row.author ?? 'Someone'),
      date: row.createdAt.toISOString().slice(0, 16),
      text: words(asText(row.body).slice(0, TEXT_MAX)),
      ...(decision && {
        decision: by
          ? ('no longer holds' as const)
          : decision.over
            ? ('is over' as const)
            : ('holds' as const),
        ...(decision.lastDay && { lastDay: decision.lastDay }),
        ...(decision.words && { decided: words(decision.words) }),
        ...(by && given.has(by) && { replacedBy: by }),
      }),
    }
  })
}

/** What a model is told of the marks, wherever it meets them: a workspace may have a prompt of its own. */
const MARKS =
  'A message people recorded as a decision has `decision`: "holds" is what goes now, over anything else said about it. "no longer holds" was replaced, by `replacedBy` where that is given: never answer with it. "is over" was for an occasion that ended with `lastDay`: speak of it as past.'

export const DECISIONS_TOOL = 'list_decisions'
const DECISIONS_LISTED = 40

const decisionsInput = z.object({
  channel: z
    .string()
    .max(200)
    .optional()
    .describe('The name of one channel. Left out: this conversation and every other you may read.'),
})

/** The recorded decisions that hold, this conversation's first and then the newest, each with what it took the place of. */
async function standingDecisions(
  searcher: Searcher,
  asked: AskEchoPayload,
  alone: boolean,
  apps: AppWords,
  channel?: string
) {
  const { db, tenantId } = searcher
  const d = messagingDecisions
  const read = readerOf(searcher, asked, alone)
  const holds = exists(
    db
      .select({ one: sql`1` })
      .from(d)
      .where(
        and(
          eq(d.tenantId, tenantId),
          eq(d.channelId, messagingMessages.channelId),
          eq(d.messageId, messagingMessages.id),
          holdsNow(db)
        )
      )
  )
  const name = channel?.trim().replace(/^#/, '')
  const rows = await read(
    and(
      holds,
      notBlocked(searcher),
      name ? sql`lower(${messagingChannels.name}) = lower(${name})` : undefined
    ),
    [
      desc(sql`${messagingMessages.channelId} = ${asked.channelId}`),
      desc(messagingMessages.createdAt),
      asc(messagingMessages.id),
    ],
    DECISIONS_LISTED
  )
  const recorded = await recordedIn(
    db,
    tenantId,
    rows.map(row => row.channelId)
  )
  const beforeIds = rows.flatMap(row => recorded.get(row.id)?.replaces ?? [])
  const before = beforeIds.length
    ? await read(
        and(inArray(messagingMessages.id, beforeIds), notBlocked(searcher)),
        [],
        beforeIds.length
      )
    : []
  const results = await asResults(searcher, asked, [...rows, ...before], recorded, apps)
  const byId = new Map(results.map(one => [one.id, one]))
  return results.slice(0, rows.length).map(({ decision: _, ...one }) => {
    const earlier = byId.get(recorded.get(one.id)?.replaces ?? '')
    return { ...one, ...(earlier && { inPlaceOf: earlier.decided ?? earlier.text }) }
  })
}

export function decisionsTool(
  searcher: Searcher,
  asked: AskEchoPayload,
  alone = false,
  apps: AppWords = appWords()
): Tool {
  const tool: Tool<z.infer<typeof decisionsInput>> = {
    name: DECISIONS_TOOL,
    description: `List what people recorded as decisions and still holds, the newest ${DECISIONS_LISTED}. Use it when somebody asks what was decided or agreed, or for a plan, a time or a choice the messages you have do not settle. \`inPlaceOf\` is the earlier decision it replaced, which no longer holds; \`lastDay\` is the day after which one for a single occasion is over. Those that are over are not listed.`,
    schema: decisionsInput,
    egress: false,
    handler: async ({ channel }) =>
      JSON.stringify({
        messages: await standingDecisions(searcher, asked, alone, apps, channel),
      }),
  }
  return tool as Tool
}

const searchInput = z.object({
  query: z.string().min(1).max(500).describe('What the messages you are looking for would say.'),
})

/** `own` words the description only: the reach is the query's to say. */
export function searchTool(
  searcher: Searcher,
  asked: AskEchoPayload,
  signal: AbortSignal,
  own = false,
  alone = false,
  apps: AppWords = appWords()
): Tool {
  const tool: Tool<z.infer<typeof searchInput>> = {
    name: SEARCH_TOOL,
    description: `Search the messages of ${own ? 'everything the person asking can read' : alone ? 'this conversation' : 'public channels and of this conversation'} by their words and meaning. Returns matching messages with those around them. ${MARKS}`,
    schema: searchInput,
    egress: false,
    handler: async ({ query }) =>
      JSON.stringify({
        messages: await searchReach(searcher, asked, query, signal, alone, apps),
      }),
  }
  return tool as Tool
}
