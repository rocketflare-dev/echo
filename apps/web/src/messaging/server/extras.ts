/**
 * A message as the API answers it: its thread, reactions, files and mentioned names added. At
 * most twelve queries, however many messages there are: one for what no message has (a mention, a
 * thread, a source, a message asked about, an answer in the making) is not sent.
 */
import { rows } from '@rocketflare/kit-sdk/db'
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { LOOKING_EMOJI, LOOKING_MINUTES } from '@rocketflare/shared/answered-before/index'
import { appPictureUrl } from '@rocketflare/shared/apps/index'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import type { MessageCard } from '@rocketflare/shared/cards/index'
import { type PrivateTo, privateLine } from '@rocketflare/shared/echo-tools/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { REACTION_NAMES_MAX, type Reaction } from '@rocketflare/shared/reactions/index'
import type { Kept } from '@rocketflare/shared/remember/index'
import { and, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm'
import {
  messagingChannels,
  messagingEarlierAnswers,
  messagingMessages,
  messagingReactions,
  messagingThreadMembers,
} from '../db/schema'
import { belongsToWorkspace } from './access'
import { earlierQuotes, type Quote } from './earlier-answers/quotes'
import { aboutsOf } from './echo/about'
import { openDocuments } from './echo/documents'
import { keptFacts } from './facts/remember'
import { filesOf } from './files/service'
import { isGuest, knownTo } from './guests/rules'
import { mentionsIn } from './mentions/parse'
import { readableBy } from './search/readable'
import type { Db, Found } from './store'

async function reactionsOf(db: Db, ctx: PersonCtx, messageIds: string[]) {
  const r = messagingReactions
  const e = messagingEarlierAnswers
  // `offset 0` has these messages' reactions read first, and no others. Joined directly, Postgres may start
  // from the people instead, whose policy it takes to be costly, and read every reaction they ever made.
  // The names are cut in the database: a popular reaction sends ten, not everyone's.
  const found = rows<Reaction & { messageId: string; names: string[] | null; looking: boolean }>(
    await db.execute(sql`
      select r.message_id as "messageId", r.emoji, false as looking, min(r.created_at) as first,
        count(*)::int as count,
        bool_or(r.user_id = ${ctx.userId}) as mine,
        (array_agg(u.name order by r.created_at, r.user_id)
          filter (where u.name is not null))[1:${sql.raw(String(REACTION_NAMES_MAX))}] as names
      from (
        select ${r.messageId}, ${r.emoji}, ${r.userId}, ${r.createdAt}
        from ${r}
        where ${and(eq(r.tenantId, ctx.tenantId), inArray(r.messageId, messageIds))}
        offset 0
      ) r
      inner join ${users} u on u.id = r.user_id
      group by r.message_id, r.emoji
      union all
      select ${e.messageId}, ${LOOKING_EMOJI}, true, ${e.createdAt}, 1, false, array[${ECHO_NAME}]
      from ${e}
      where ${and(eq(e.tenantId, ctx.tenantId), inArray(e.messageId, messageIds), isNull(e.answerMessageId), isNull(e.answerFactId))}
        and ${e.createdAt} > now() - make_interval(mins => ${LOOKING_MINUTES})
      order by looking, first, emoji`)
  )
  const byMessage = new Map<string, Reaction[]>()
  for (const { messageId, names, emoji, count, mine, looking } of found) {
    const list = byMessage.get(messageId) ?? []
    // Echo has no account to react with, and somebody may have used its emoji.
    const same = looking ? list.find(one => one.emoji === emoji) : undefined
    if (same) {
      same.count += 1
      same.names = [...same.names, ECHO_NAME].slice(0, REACTION_NAMES_MAX)
    } else list.push({ emoji, count, mine, names: names ?? [] })
    byMessage.set(messageId, list)
  }
  return byMessage
}

/** Names of this workspace's members only: an id from elsewhere stays an id. */
export const namesOf = (db: Db, ctx: PersonCtx, userIds: string[]) =>
  memberNames(db, ctx.tenantId, userIds, knownTo({ ...ctx, db }, tenantUsers.userId))

async function memberNames(db: Db, tenantId: string, userIds: string[], also?: SQL) {
  if (!userIds.length) return new Map<string, { id: string; name: string | null }>()
  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .where(
      and(
        eq(tenantUsers.tenantId, tenantId),
        inArray(tenantUsers.userId, userIds),
        belongsToWorkspace,
        also
      )
    )
  return new Map(rows.map(row => [row.id, row]))
}

/** How far the caller has read in each of these threads they are in. */
async function threadReads(db: Db, ctx: PersonCtx, rootIds: string[]) {
  if (!rootIds.length) return new Map<string, number>()
  const t = messagingThreadMembers
  const rows = await db
    .select({ rootId: t.rootId, lastReadSeq: t.lastReadSeq })
    .from(t)
    .where(and(eq(t.tenantId, ctx.tenantId), eq(t.userId, ctx.userId), inArray(t.rootId, rootIds)))
  return new Map(rows.map(row => [row.rootId, row.lastReadSeq]))
}

/** A thread's row shows this many faces, found among this many of its latest replies. */
const FACES = 3
export const FACES_FROM_REPLIES = 10

interface Faces {
  repliers: NonNullable<Message['author']>[]
  /** How many of them replied after Echo, when it is among the last to reply. */
  echoAt?: number
}

/** Who replied last in each of these threads, Echo included. A long thread costs what a short one does. */
async function repliersOf(db: Db, ctx: PersonCtx, roots: { id: string; channelId: string }[]) {
  const byRoot = new Map<string, Faces>()
  if (!roots.length) return byRoot
  const m = messagingMessages
  const wanted = sql.join(
    roots.map(root => sql`(${root.id}::uuid, ${root.channelId}::uuid)`),
    sql`, `
  )
  const found = rows<{
    rootId: string
    /** `null`: Echo. */
    id: string | null
    name: string | null
    avatarUrl: string | null
  }>(
    await db.execute(sql`
      select o.id as "rootId", u.id, u.name, u.avatar_url as "avatarUrl"
      from (values ${wanted}) as o(id, channel_id)
      cross join lateral (
        select ${m.authorUserId} as author, ${m.seq} as seq, ${m.deletedAt} as deleted_at,
          ${m.echoState} is not null as echo
        from ${m}
        where ${m.tenantId} = ${ctx.tenantId} and ${m.channelId} = o.channel_id and ${m.rootId} = o.id
        order by ${m.seq} desc
        limit ${sql.raw(String(FACES_FROM_REPLIES))}
      ) r
      left join ${users} u on u.id = r.author
      where r.deleted_at is null and (r.echo or u.id is not null)
      group by o.id, u.id
      order by max(r.seq) desc`)
  )
  for (const { rootId, id, ...person } of found) {
    const faces = byRoot.get(rootId) ?? { repliers: [] }
    byRoot.set(rootId, faces)
    if (faces.repliers.length >= FACES) continue
    if (id === null) faces.echoAt = faces.repliers.length
    else faces.repliers.push({ id, ...person })
  }
  return byRoot
}

type Source = NonNullable<Message['echo']>['sources'][number]

/** Those of these sources that are still there and that the caller may read now. */
async function sourcesOf(db: Db, ctx: PersonCtx, ids: string[]) {
  const byId = new Map<string, Source>()
  if (!ids.length) return byId
  const m = messagingMessages
  const found = await db
    .select({
      id: m.id,
      channelId: m.channelId,
      channelName: messagingChannels.name,
      rootId: m.rootId,
      seq: m.seq,
    })
    .from(m)
    .innerJoin(
      messagingChannels,
      and(eq(messagingChannels.tenantId, m.tenantId), eq(messagingChannels.id, m.channelId))
    )
    .where(
      and(
        eq(m.tenantId, ctx.tenantId),
        inArray(m.id, ids),
        isNull(m.deletedAt),
        readableBy({ ...ctx, db })
      )
    )
  for (const source of found) byId.set(source.id, source)
  return byId
}

/** Whose private messages these are, by message. A person who has left keeps theirs, unnamed. */
async function privatesOf(db: Db, ctx: PersonCtx, found: Found[]) {
  const whose = found.flatMap(({ message: { id, privateToUserId } }) =>
    privateToUserId ? [{ id, userId: privateToUserId }] : []
  )
  const names = await namesOf(db, ctx, [...new Set(whose.map(one => one.userId))])
  return new Map(
    whose.map(({ id, userId }) => [
      id,
      { mine: userId === ctx.userId, name: names.get(userId)?.name ?? null },
    ])
  )
}

/** Echo's messages still in the making that answer the caller, who may stop them. */
async function stoppable(db: Db, ctx: PersonCtx, found: Found[]): Promise<Set<string>> {
  const working = found.flatMap(({ message: { id, echoState, echoQuestionId, deletedAt } }) =>
    echoState === 'thinking' && echoQuestionId && !deletedAt ? [{ id, echoQuestionId }] : []
  )
  if (!working.length) return new Set()
  const m = messagingMessages
  const own = await db
    .select({ id: m.id })
    .from(m)
    .where(
      and(
        eq(m.tenantId, ctx.tenantId),
        inArray(
          m.id,
          working.map(one => one.echoQuestionId)
        ),
        eq(m.authorUserId, ctx.userId)
      )
    )
  const asked = new Set(own.map(row => row.id))
  return new Set(working.flatMap(one => (asked.has(one.echoQuestionId) ? [one.id] : [])))
}

/**
 * Echo's message as this reader gets it. The one place that decides who gets a private message's text:
 * for anyone but its person there is a line in its place, and nothing of where it came from. A guest is
 * given the words, and of what hangs under them only the messages they may read themselves.
 */
function echoOf(
  { message }: Pick<Found, 'message'>,
  privateTo: PrivateTo | undefined,
  sources: Map<string, Source>,
  documents: Map<string, { id: string; title: string }>,
  saved: Map<string, Kept>,
  mayStop: boolean,
  guest: boolean,
  quote: Quote | undefined
): { body: string; echo: Message['echo'] } {
  const { echoState: state, body, deletedAt } = message
  if (!state) return { body, echo: null }
  if (privateTo && !privateTo.mine && !deletedAt)
    return state === 'thinking'
      ? { body: '', echo: { state, sources: [] } }
      : { body: privateLine(privateTo.name), echo: { state: 'answered', sources: [], privateTo } }
  const cited = (message.echoSourceIds ?? []).flatMap(id => documents.get(id) ?? [])
  const about = [
    ...(message.echoSourceIds ?? []).flatMap(id => saved.get(id) ?? []),
    ...(quote?.about ? [quote.about] : []),
  ]
  const kept = [...new Map(about.map(one => [one.id, one])).values()]
  const { tool: _kept, ...ask } = message.echoAsk?.asks[0] ?? { tool: undefined }
  return {
    body: quote?.body ?? body,
    echo: {
      state,
      sources: (message.echoSourceIds ?? []).flatMap(id => sources.get(id) ?? []),
      ...(cited.length && { documents: cited }),
      ...(kept.length && { kept }),
      ...(privateTo && { privateTo }),
      // What the workspace has connected, and what a tool is about to be given.
      ...(!guest && message.echoServices?.length && { services: message.echoServices }),
      ...(!guest && message.echoSpent && { spent: message.echoSpent }),
      ...(!guest && state === 'asking' && 'id' in ask && { ask }),
      ...(mayStop && { mayStop }),
      ...(quote?.mayJudge && { mayJudge: true }),
    },
  }
}

/** Without what is kept beside a ready-made app's card: when its service last changed it (`apps/post.ts`). */
function shownCard(kept: MessageCard & { asOf?: string }): MessageCard {
  const { asOf: _, ...card } = kept
  return card
}

/** What a message says to every reader alike. */
const plainOf = ({ message, author, authorIs, app }: Found) => ({
  id: message.id,
  channelId: message.channelId,
  clientId: message.clientId,
  rootId: message.rootId,
  seq: message.seq,
  rev: message.rev,
  // An app's own name and picture, so that whatever knows no apps names it rightly.
  author: app
    ? {
        id: app.id,
        name: app.name,
        avatarUrl: app.pictureVersion ? appPictureUrl(app.id, app.pictureVersion) : null,
      }
    : author,
  ...(app && { app: { id: app.id } }),
  ...(message.viaApp && { via: message.viaApp }),
  ...(message.card && { card: shownCard(message.card) }),
  ...(authorIs && !message.echoState && { authorIs }),
  createdAt: message.createdAt,
  editedAt: message.editedAt,
  deletedAt: message.deletedAt,
})

/**
 * An app's message as it was just posted, with nobody asking: no reply, reaction or file yet. For the channel's
 * members and never a guest, who may not know of the people it names.
 */
export async function newAppMessage(db: Db, tenantId: string, found: Found): Promise<Message> {
  const { people } = mentionsIn(found.message.body)
  const names = await memberNames(db, tenantId, people)
  return {
    ...plainOf(found),
    body: found.message.body,
    echo: null,
    thread: null,
    reactions: [],
    files: [],
    mentions: people.flatMap(id => names.get(id) ?? []),
  }
}

export async function toMessages(db: Db, ctx: PersonCtx, found: Found[]): Promise<Message[]> {
  if (!found.length) return []
  const guest = isGuest(ctx)
  const mentioned = found.map(({ message }) => mentionsIn(message.body).people)
  const threads = found.flatMap(f => (f.message.lastReplySeq > 0 ? [f.message] : []))
  const cited = [
    ...new Set(
      found.flatMap(({ message: m }) =>
        !m.privateToUserId || m.privateToUserId === ctx.userId ? (m.echoSourceIds ?? []) : []
      )
    ),
  ]
  const asked = found.flatMap(f =>
    f.message.echoAboutId && !f.message.deletedAt ? [f.message.echoAboutId] : []
  )
  const [
    reactions,
    names,
    reads,
    files,
    faces,
    sources,
    documents,
    saved,
    abouts,
    privates,
    own,
    quotes,
  ] = await Promise.all([
    reactionsOf(
      db,
      ctx,
      found.map(f => f.message.id)
    ),
    namesOf(db, ctx, [...new Set(mentioned.flat())]),
    threadReads(
      db,
      ctx,
      threads.map(root => root.id)
    ),
    filesOf(
      db,
      ctx,
      found.map(f => f.message.id)
    ),
    repliersOf(db, ctx, threads),
    sourcesOf(db, ctx, cited),
    // The Knowledge base and what is kept are the workspace's own people's: asked for none of a guest's.
    openDocuments(db, { ...ctx.scope, conversationFiles: true }, guest ? [] : cited),
    keptFacts(db, ctx.tenantId, guest ? [] : cited),
    aboutsOf(db, ctx, [...new Set(asked)]),
    privatesOf(db, ctx, found),
    stoppable(db, ctx, found),
    earlierQuotes(
      { ...ctx, db },
      found.map(f => f.message)
    ),
  ])
  const opened = new Map(documents.open.map(one => [one.id, one]))
  const kept = new Map(saved.map(one => [one.id, one.entity]))
  return found.map((one, i) => {
    const { message } = one
    const read = reads.get(message.id)
    const about = message.deletedAt ? undefined : abouts.get(message.echoAboutId ?? '')
    return {
      ...plainOf(one),
      ...echoOf(
        { message },
        privates.get(message.id),
        sources,
        opened,
        kept,
        own.has(message.id),
        guest,
        quotes.get(message.echoQuestionId ?? '')
      ),
      ...(about && { about }),
      thread:
        message.lastReplySeq > 0 && message.lastReplyAt
          ? {
              replyCount: message.replyCount,
              lastSeq: message.lastReplySeq,
              lastReplyAt: message.lastReplyAt,
              ...(faces.get(message.id) ?? { repliers: [] }),
              unread: read !== undefined && read < message.lastReplySeq,
              lastReadSeq: read ?? null,
            }
          : null,
      reactions: reactions.get(message.id) ?? [],
      files: files.get(message.id) ?? [],
      mentions: (mentioned[i] ?? []).flatMap(id => names.get(id) ?? []),
    }
  })
}

export async function toMessage(db: Db, ctx: PersonCtx, found: Found): Promise<Message> {
  const [message] = await toMessages(db, ctx, [found])
  if (!message) throw new Error('toMessage: nothing to answer')
  return message
}
