/**
 * What the search box finds of Echo's: channels, people, messages and files (`searchLists`, the kit's).
 *
 * Each asks `readable.ts` in its own query and answers an empty list to someone who may see nothing.
 * None of them throws over a channel, or says that something was left out.
 */
import { SEARCH_KIND } from '@rocketflare/kit-contracts/search'
import { containsPattern } from '@rocketflare/kit-sdk/db'
import type { AnyServerDomain } from '@rocketflare/kit-sdk/plugin-types'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { BLOCKED_MESSAGE_WORDS } from '@rocketflare/shared/blocking/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import {
  channelHref,
  messageHref,
  personHref,
  SEARCH_KINDS,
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
import { shownKind } from '../community/open'
import { notEchoConversation } from '../echo/conversation'
import { emailSeenBy, knownTo } from '../guests/rules'
import { otherPeople } from '../places'
import { findMessages } from './find-messages'
import { nameRank } from './match'
import { readableBy, type Searcher, searcherBelongs } from './readable'

type SearchList = NonNullable<AnyServerDomain['searchLists']>[number]
type SearchInput = Parameters<SearchList['find']>[1]

const guard = { action: 'read', subject: MESSAGING_CHANNEL_SUBJECT } as const
const TITLE_MAX = 200
const SNIPPET_MAX = 240

/** `kind` as the client is told it: a community channel is public. */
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

async function searchChannels(ctx: Searcher, { q, limit }: SearchInput) {
  const name = q.replace(/^#/, '')
  const person = q.replace(/^@/, '')
  const mine = messagingChannelMembers
  const [named, direct] = await Promise.all([
    name
      ? ctx.db
          .select({
            id: messagingChannels.id,
            kind: messagingChannels.kind,
            isCommunity: messagingChannels.isCommunity,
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
          .limit(limit)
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
          .limit(limit)
      : [],
  ])
  const people = await otherPeople(
    ctx,
    direct.map(channel => channel.id)
  )
  return [
    ...named.map(({ id, name, ...channel }) => {
      const kind = shownKind(channel)
      return {
        title: place({ kind, name }),
        detail: kind === 'private' ? 'Private channel' : null,
        id,
        href: channelHref(id),
      }
    }),
    ...direct.map(({ id }) => ({
      title: (people.get(id) ?? [])
        .map(who => who.name || who.email)
        .join(', ')
        .slice(0, TITLE_MAX),
      detail: 'Direct message',
      id: id,
      href: channelHref(id),
    })),
  ].slice(0, limit)
}

/** Everyone in the workspace but the caller: the result opens a direct message with them. */
async function searchPeople(ctx: Searcher, { q, limit }: SearchInput) {
  const text = q.replace(/^@/, '')
  if (!text) return []
  const pattern = containsPattern(text)
  const found = await ctx.db
    .select({ id: users.id, name: users.name, email: emailSeenBy(ctx) })
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        belongsToWorkspace,
        ne(tenantUsers.userId, ctx.userId),
        searcherBelongs(ctx),
        knownTo(ctx, tenantUsers.userId),
        // A guest is not told an address, so none of theirs finds anyone.
        or(ilike(users.name, pattern), ilike(emailSeenBy(ctx), pattern))
      )
    )
    .orderBy(asc(nameRank(users.name, text)), asc(users.name), asc(users.email))
    .limit(limit)
  return found.map(person => ({
    title: (person.name || person.email).slice(0, TITLE_MAX),
    detail: person.email || null,
    id: person.id,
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

/** One hit per message, naming each of its files that matches. */
async function searchFiles(ctx: Searcher, { q: asked, limit }: SearchInput) {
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
      channel: {
        kind: messagingChannels.kind,
        isCommunity: messagingChannels.isCommunity,
        name: messagingChannels.name,
      },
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
    .limit(limit)
  const covered = await coveredOf(
    ctx,
    found.map(({ message }) => message.id)
  )
  return found.map(({ message, channel, author, names }) => ({
    title: covered.has(message.id) ? BLOCKED_MESSAGE_WORDS : names.slice(0, TITLE_MAX),
    detail: saidIn(author, { kind: shownKind(channel), name: channel.name }),
    id: message.id,
    href: messageHref(message),
  }))
}

async function searchMessages(ctx: Searcher, input: SearchInput) {
  const { found } = await findMessages(ctx, { q: input.q, pool: input.limit, signal: input.signal })
  const covered = await coveredOf(
    ctx,
    found.map(message => message.id)
  )
  return found.map(message => ({
    title: saidIn(message.author, message.channel).slice(0, TITLE_MAX),
    detail: covered.has(message.id) ? BLOCKED_MESSAGE_WORDS : snippet(message.text, input.q),
    id: message.id,
    href: messageHref(message),
  }))
}

type Find = (ctx: Searcher, input: SearchInput) => ReturnType<SearchList['find']>

const list = (kind: string, label: string, order: number, find: Find): SearchList => ({
  kind,
  label,
  order,
  guard,
  find: ({ cfg, auth, ...ctx }, input) =>
    find({ ...ctx, config: cfg, actor: auth.actor ?? { kind: 'public' } }, input),
})

/** Before the kit's own, which start at 10. */
export const searchLists = [
  list(SEARCH_KINDS.channel, 'Channels', 1, searchChannels),
  list(SEARCH_KINDS.message, 'Messages', 3, searchMessages),
  list(SEARCH_KINDS.file, 'Files', 4, searchFiles),
]

/** Answers the kit's own kind, `person`, so `src/kit.ts` puts it in the place of the kit's list. */
export const peopleSearchList = list(SEARCH_KIND.person, 'People', 2, searchPeople)
