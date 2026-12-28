/**
 * What ⌘K finds of Echo's: channels, people, files and messages. `global-search` reads these from
 * the domain's `extensions`; it is not imported, so their shape is checked when it reads them.
 *
 * Each asks `readable.ts` in its own query and answers an empty list to someone who may see nothing.
 * None of them throws over a channel, or says that something was left out.
 */
import { containsPattern } from '@rocketflare/kit-sdk/db'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { BLOCKED_MESSAGE_WORDS } from '@rocketflare/shared/blocking/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import {
  channelHref,
  messageHref,
  personHref,
  SEARCH_KINDS,
  SEARCH_PROVIDERS,
  THREAD_SOURCE_PREFIX,
} from '@rocketflare/shared/search/index'
import { and, asc, desc, eq, ilike, inArray, isNull, min, ne, or, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingChannelMembers,
  messagingChannels,
  messagingFiles,
  messagingMessages,
} from '../../db/schema'
import { belongsToWorkspace } from '../access'
import { hasBlocked } from '../blocking/rules'
import { notEchoConversation } from '../echo/conversation'
import { otherPeople } from '../places'
import { findMessages } from './find-messages'
import { nameRank } from './match'
import { readableBy, type Searcher, searcherBelongs } from './readable'

interface SearchInput {
  q: string
  /** The most hits to answer. */
  pool: number
  signal: AbortSignal
  reportSemantic?: (state: 'used' | 'unavailable') => void
}

const guard = { action: 'read', subject: MESSAGING_CHANNEL_SUBJECT }
const TITLE_MAX = 200
const SNIPPET_MAX = 240

const place = ({ kind, name }: Pick<MessagingChannelRow, 'kind' | 'name'>) =>
  kind === 'dm' ? 'a direct message' : kind === 'public' ? `#${name}` : `${name}`

const saidIn = (author: string | null, channel: Pick<MessagingChannelRow, 'kind' | 'name'>) =>
  `${author ?? 'Someone'} in ${place(channel)}`

/** The text around the first word of the query it holds, else its start. */
function snippet(text: string, q: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= SNIPPET_MAX) return flat
  const lower = flat.toLowerCase()
  const places = (q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .map(word => lower.indexOf(word))
    .filter(at => at >= 0)
  const from = places.length ? Math.max(0, Math.min(...places) - 60) : 0
  const cut = flat.slice(from, from + SNIPPET_MAX)
  return `${from ? '…' : ''}${cut}${from + SNIPPET_MAX < flat.length ? '…' : ''}`
}

async function searchChannels(ctx: Searcher, { q, pool }: SearchInput) {
  const name = q.replace(/^#/, '')
  const person = q.replace(/^@/, '')
  const mine = messagingChannelMembers
  const [named, direct] = await Promise.all([
    name
      ? ctx.db
          .select({
            id: messagingChannels.id,
            kind: messagingChannels.kind,
            name: messagingChannels.name,
          })
          .from(messagingChannels)
          .where(
            and(
              readableBy(ctx),
              notEchoConversation(),
              ilike(messagingChannels.name, containsPattern(name))
            )
          )
          .orderBy(asc(nameRank(messagingChannels.name, name)), asc(messagingChannels.name))
          .limit(pool)
      : [],
    person
      ? ctx.db
          .select({ id: messagingChannels.id })
          .from(messagingChannels)
          .innerJoin(
            mine,
            and(
              eq(mine.tenantId, messagingChannels.tenantId),
              eq(mine.channelId, messagingChannels.id)
            )
          )
          .innerJoin(users, eq(users.id, mine.userId))
          .where(
            and(
              readableBy(ctx),
              notEchoConversation(),
              eq(messagingChannels.kind, 'dm'),
              ne(mine.userId, ctx.userId),
              ilike(users.name, containsPattern(person))
            )
          )
          .groupBy(messagingChannels.id)
          // Of two with the same person, the one with fewer people.
          .orderBy(
            asc(min(nameRank(users.name, person))),
            asc(sql`length(${messagingChannels.dmKey})`),
            asc(messagingChannels.id)
          )
          .limit(pool)
      : [],
  ])
  const people = await otherPeople(
    ctx,
    direct.map(channel => channel.id)
  )
  return [
    ...named.map(channel => ({
      kind: SEARCH_KINDS.channel,
      title: place(channel),
      snippet: channel.kind === 'private' ? 'Private channel' : null,
      ref: channel.id,
      href: channelHref(channel.id),
    })),
    ...direct.map(({ id }) => ({
      kind: SEARCH_KINDS.channel,
      title: (people.get(id) ?? [])
        .map(who => who.name || who.email)
        .join(', ')
        .slice(0, TITLE_MAX),
      snippet: 'Direct message',
      ref: id,
      href: channelHref(id),
    })),
  ].slice(0, pool)
}

/** Everyone in the workspace but the caller: the result opens a direct message with them. */
async function searchPeople(ctx: Searcher, { q, pool }: SearchInput) {
  const text = q.replace(/^@/, '')
  if (!text) return []
  const pattern = containsPattern(text)
  const found = await ctx.db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        belongsToWorkspace,
        ne(tenantUsers.userId, ctx.userId),
        searcherBelongs(ctx),
        or(ilike(users.name, pattern), ilike(users.email, pattern))
      )
    )
    .orderBy(asc(nameRank(users.name, text)), asc(users.name), asc(users.email))
    .limit(pool)
  return found.map(person => ({
    kind: SEARCH_KINDS.person,
    title: (person.name || person.email).slice(0, TITLE_MAX),
    snippet: person.email,
    ref: person.id,
    href: personHref(person.id),
  }))
}

/** Which of these messages were written by someone the searcher has blocked: a result shows no words of theirs. */
async function coveredOf(ctx: Searcher, ids: string[]): Promise<Set<string>> {
  const m = messagingMessages
  if (!ids.length) return new Set()
  const rows = await ctx.db
    .select({ id: m.id })
    .from(m)
    .where(
      and(
        eq(m.tenantId, ctx.tenantId),
        inArray(m.id, ids),
        hasBlocked(ctx.db, ctx.tenantId, ctx.userId, m.authorUserId)
      )
    )
  return new Set(rows.map(row => row.id))
}

/** One hit per message, naming each of its files that matches: hits are told apart by their link. */
async function searchFiles(ctx: Searcher, { q: asked, pool }: SearchInput) {
  // An accent comes as one character or two: a Mac's file names have two.
  const q = asked.normalize('NFC')
  const name = sql`normalize(${messagingFiles.name}, NFC)`
  const found = await ctx.db
    .select({
      message: {
        id: messagingMessages.id,
        channelId: messagingMessages.channelId,
        rootId: messagingMessages.rootId,
        seq: messagingMessages.seq,
      },
      channel: { kind: messagingChannels.kind, name: messagingChannels.name },
      author: users.name,
      names: sql<string>`string_agg(${messagingFiles.name}, ', ' order by ${messagingFiles.position})`,
    })
    .from(messagingFiles)
    .innerJoin(
      messagingMessages,
      and(
        eq(messagingMessages.tenantId, ctx.tenantId),
        eq(messagingMessages.id, messagingFiles.messageId),
        isNull(messagingMessages.deletedAt)
      )
    )
    .innerJoin(messagingChannels, eq(messagingChannels.id, messagingMessages.channelId))
    .leftJoin(users, eq(users.id, messagingMessages.authorUserId))
    .where(
      and(
        eq(messagingFiles.tenantId, ctx.tenantId),
        readableBy(ctx),
        notEchoConversation(),
        ilike(name, containsPattern(q))
      )
    )
    .groupBy(messagingMessages.id, messagingChannels.id, users.id)
    .orderBy(
      asc(min(nameRank(name, q))),
      desc(messagingMessages.createdAt),
      asc(messagingMessages.id)
    )
    .limit(pool)
  const covered = await coveredOf(
    ctx,
    found.map(({ message }) => message.id)
  )
  return found.map(({ message, channel, author, names }) => ({
    kind: SEARCH_KINDS.file,
    title: covered.has(message.id) ? BLOCKED_MESSAGE_WORDS : names.slice(0, TITLE_MAX),
    snippet: saidIn(author, channel),
    ref: message.id,
    href: messageHref(message),
  }))
}

async function searchMessages(ctx: Searcher, input: SearchInput) {
  const { found, semantic } = await findMessages(ctx, input)
  input.reportSemantic?.(semantic)
  const covered = await coveredOf(
    ctx,
    found.map(message => message.id)
  )
  return found.map(message => ({
    kind: SEARCH_KINDS.message,
    title: saidIn(message.author, message.channel).slice(0, TITLE_MAX),
    snippet: covered.has(message.id) ? BLOCKED_MESSAGE_WORDS : snippet(message.text, input.q),
    ref: message.id,
    href: messageHref(message),
    // Found by meaning alone: half a vote, as the palette's own document results count one.
    // No `halves`: the palette would tag each message "keyword" or "meaning".
    ...(!message.byWords && { weight: 0.5 }),
  }))
}

/**
 * Files before messages, in this list and by `order`: a message found by its text and by its file's
 * name is one result, and those two say which name and kind it takes.
 */
export const searchProviders = [
  {
    id: SEARCH_PROVIDERS.channels,
    label: 'Channels',
    kinds: [
      { kind: SEARCH_KINDS.channel, label: 'Channels', badge: 'channel', tone: 'accent', order: 1 },
    ],
    guard,
    search: searchChannels,
  },
  {
    id: SEARCH_PROVIDERS.people,
    label: 'People',
    kinds: [
      { kind: SEARCH_KINDS.person, label: 'People', badge: 'person', tone: 'success', order: 2 },
    ],
    guard,
    search: searchPeople,
  },
  {
    id: SEARCH_PROVIDERS.files,
    label: 'Files',
    kinds: [{ kind: SEARCH_KINDS.file, label: 'Files', badge: 'file', tone: 'warning', order: 3 }],
    guard,
    search: searchFiles,
  },
  {
    id: SEARCH_PROVIDERS.messages,
    label: 'Messages',
    kinds: [
      { kind: SEARCH_KINDS.message, label: 'Messages', badge: 'message', tone: 'info', order: 4 },
    ],
    guard,
    claimsSources: [THREAD_SOURCE_PREFIX],
    search: searchMessages,
  },
]
