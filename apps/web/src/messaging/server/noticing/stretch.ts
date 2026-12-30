/**
 * What of one place is to be asked about, if it is time: read and claimed in one short transaction, so the model is
 * asked with none open. What nobody wants is passed over for good, and costs no call.
 */
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import { HOME_DAYS } from '@rocketflare/shared/home/index'
import { UNREAD_MAX } from '@rocketflare/shared/pause-reading/index'
import { and, asc, desc, eq, gt, inArray, isNull, lte, type SQL, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingBlocks,
  messagingChannelMembers,
  messagingHomeItems,
  messagingMentions,
  messagingMessages,
} from '../../db/schema'
import { QUIET_MS, untilGap } from '../facts/gap'
import { spoken } from '../facts/stretch'
import { plainText } from '../search/text'
import type { Db } from '../store'
import {
  CLAIM_SECONDS,
  claim,
  isClaimed,
  lockMark,
  type Mark,
  moveMark,
  type Place,
  saidIn,
} from './marks'
import { READ_KINDS } from './note'
import type { Asked, ClefAsker, Line } from './questions'
import { homeReaders } from './settings'

const m = messagingMessages
const h = messagingHomeItems

/** Of one message, so that fifty long ones still fit the model. */
const WORDS_MAX = 1000
/** Lines from earlier readings that are still open, the newest. */
const STILL_OPEN_MAX = 20

export type Conversation = Pick<MessagingChannelRow, 'id' | 'kind' | 'name'>

const spokenColumns = {
  id: m.id,
  rootId: m.rootId,
  seq: m.seq,
  body: m.body,
  /** `at` for `untilGap`. */
  at: m.createdAt,
  authorId: m.authorUserId,
  author: users.name,
}
const selectLines = (tx: Db, where: SQL | undefined) =>
  tx.select(spokenColumns).from(m).leftJoin(users, eq(users.id, m.authorUserId)).where(where)
type Spoken = Awaited<ReturnType<typeof selectLines>>[number]

export interface StretchLine extends Line {
  id: string
  body: string
  authorId: string | null
  sentAt: Date
  /** Said since the last reading. The others say what it is about, or are still open. */
  fresh: boolean
}

export interface Stretch {
  mark: Mark
  lines: StretchLine[]
  /** Read as far as this. */
  lastSeq: number
}
export interface Taken {
  stretch?: Stretch
  /** Look at this place again, after so many seconds. */
  again?: number
  /** Nothing was read yet: it is too soon, or today's budget is spent. */
  later?: boolean
}

/**
 * Who each of these messages was put to: the other one in a direct message of two, or whoever it names. Of `readers`
 * alone, never its author, nor somebody who has blocked them.
 */
export async function putTo(
  tx: Db,
  tenantId: string,
  channel: Pick<Conversation, 'id' | 'kind'>,
  messages: readonly { id: string; authorId: string | null }[],
  readers: ReadonlySet<string>
): Promise<Map<string, string[]>> {
  if (!messages.length || !readers.size) return new Map()
  const n = messagingMentions
  const cm = messagingChannelMembers
  const b = messagingBlocks
  const ids = messages.map(one => one.id)
  const named = await tx
    .select({ messageId: n.messageId, userId: n.userId })
    .from(n)
    .where(
      and(
        eq(n.tenantId, tenantId),
        eq(n.channelId, channel.id),
        inArray(n.messageId, ids),
        eq(n.viaChannel, false)
      )
    )
  const people =
    channel.kind === 'dm'
      ? await tx
          .select({ userId: cm.userId })
          .from(cm)
          .where(and(eq(cm.tenantId, tenantId), eq(cm.channelId, channel.id)))
      : []
  const pair = people.length === 2 ? people.map(one => one.userId) : []
  const authors = [...new Set(messages.flatMap(one => one.authorId ?? []))]
  const blocks = authors.length
    ? await tx
        .select({ userId: b.userId, author: b.blockedUserId })
        .from(b)
        .where(
          and(
            eq(b.tenantId, tenantId),
            inArray(b.userId, [...readers]),
            inArray(b.blockedUserId, authors)
          )
        )
    : []
  const blocked = new Set(blocks.map(one => `${one.userId} ${one.author}`))
  return new Map(
    messages.map(({ id, authorId }) => {
      const all = [...pair, ...named.filter(one => one.messageId === id).map(one => one.userId)]
      const reached = [...new Set(all)].filter(
        userId =>
          readers.has(userId) && userId !== authorId && !blocked.has(`${userId} ${authorId}`)
      )
      return [id, reached]
    })
  )
}

/** The kinds already found in each of these messages, and those of them that are still open. */
async function foundIn(tx: Db, tenantId: string, channelId: string, messageIds: string[]) {
  const items = await tx
    .select({ messageId: h.messageId, kind: h.kind, doneAt: h.doneAt, settledAt: h.settledAt })
    .from(h)
    .where(
      and(
        eq(h.tenantId, tenantId),
        eq(h.channelId, channelId),
        inArray(h.messageId, messageIds),
        inArray(h.kind, READ_KINDS)
      )
    )
  const key = (kind: string, id: string) => `${kind === 'promise' ? 'promise' : 'open'} ${id}`
  const all = new Set(items.map(one => key(one.kind, one.messageId)))
  const open = new Set(
    items.filter(one => !one.doneAt && !one.settledAt).map(one => key(one.kind, one.messageId))
  )
  return {
    has: (kind: 'promise' | 'open', id: string) => all.has(key(kind, id)),
    isOpen: (kind: 'promise' | 'open', id: string) => open.has(key(kind, id)),
  }
}

/** Said in this place before `readSeq`, found by an earlier reading, and still open. Oldest first. */
async function stillOpen(tx: Db, place: Place, readSeq: number): Promise<Spoken[]> {
  const { tenantId, channelId } = place
  const open = tx
    .select({ id: h.messageId })
    .from(h)
    .where(
      and(
        eq(h.tenantId, tenantId),
        eq(h.channelId, channelId),
        inArray(h.kind, READ_KINDS),
        isNull(h.doneAt),
        isNull(h.settledAt)
      )
    )
  const found = await selectLines(
    tx,
    and(
      spoken(tenantId, channelId),
      saidIn(place),
      lte(m.seq, readSeq),
      gt(m.createdAt, sql`now() - make_interval(days => ${HOME_DAYS}::int)`),
      inArray(m.id, open)
    )
  )
    .orderBy(desc(m.seq))
    .limit(STILL_OPEN_MAX)
  return found.reverse()
}

/**
 * Of these messages, those whose question is not to be looked for in the channel: Echo has answered it, or people have
 * replied, and what they said is read with the thread.
 */
async function askedElsewhere(tx: Db, { tenantId, channelId }: Place, messageIds: string[]) {
  const there = and(eq(m.tenantId, tenantId), eq(m.channelId, channelId), isNull(m.deletedAt))
  const answered = await tx
    .select({ id: m.echoQuestionId })
    .from(m)
    .where(and(there, inArray(m.echoQuestionId, messageIds), eq(m.echoState, 'answered')))
  const replied = await tx
    .selectDistinct({ id: m.rootId })
    .from(m)
    .where(and(there, inArray(m.rootId, messageIds), isNull(m.echoState), isNull(m.appId)))
  return {
    byEcho: new Set(answered.map(one => one.id)),
    inThread: new Set(replied.map(one => one.id)),
  }
}

const minute = (at: Date) => at.toISOString().slice(0, 16).replace('T', ' ')

export async function takeStretch(
  tx: Db,
  asker: ClefAsker,
  channel: Conversation,
  place: Place
): Promise<Taken> {
  const { tenantId, channelId, rootId } = place
  const mark = await lockMark(tx, place)
  if (!mark || mark.unread === 0) return {}
  const quietFor = Date.now() - mark.lastMessageAt.getTime()
  if (quietFor < QUIET_MS && mark.unread < UNREAD_MAX)
    return { again: Math.ceil((QUIET_MS - quietFor) / 1000), later: true }
  // Another delivery is asking about it now.
  if (isClaimed(mark)) return { again: CLAIM_SECONDS, later: true }

  const { clefIsThere, clefMaySpend } = await import('@rocketflare/kit-ai/decisions/clef-only')
  const there = clefIsThere(asker)
  const readers = new Set(there ? await homeReaders(tx, tenantId, channelId) : [])
  if (!readers.size) {
    await moveMark(tx, place, mark, null)
    return {}
  }
  // Left unread: the hourly sweep looks again, and the new day finds it.
  if (!(await clefMaySpend({ ...asker, db: tx }))) return { later: true }

  const unread = await selectLines(
    tx,
    and(spoken(tenantId, channelId), saidIn(place), gt(m.seq, mark.readSeq))
  )
    .orderBy(asc(m.seq))
    .limit(UNREAD_MAX)
  const next = rootId ? unread : untilGap(unread)
  const last = next.at(-1)
  if (!last) {
    await moveMark(tx, place, mark, null)
    return {}
  }

  const [root] = rootId
    ? await selectLines(tx, and(spoken(tenantId, channelId), eq(m.id, rootId)))
    : []
  const said = [...(root ? [root] : []), ...(await stillOpen(tx, place, mark.readSeq)), ...next]
  const ids = said.map(one => one.id)
  const found = await foundIn(tx, tenantId, channelId, ids)
  const elsewhere = await askedElsewhere(tx, place, ids)
  const reached = await putTo(tx, tenantId, channel, said, readers)
  const asText = await plainText(
    tx,
    tenantId,
    said.map(one => one.body)
  )

  const firstFresh = said.length - next.length
  const lines: StretchLine[] = []
  for (const [i, one] of said.entries()) {
    const { id, body, authorId } = one
    const words = asText(body).replace(/\s+/g, ' ').trim().slice(0, WORDS_MAX)
    if (!words) continue
    const fresh = i >= firstFresh
    const authorReads = authorId !== null && readers.has(authorId)
    // Nothing comes after the last line that could settle it.
    const settles = i < said.length - 1
    const asks: Asked[] = []
    if (!found.has('promise', id)) {
      if (fresh && authorReads) asks.push('promise')
    } else if (settles && found.isOpen('promise', id)) asks.push('done')
    if (!found.has('open', id)) {
      const here = id === rootId || (fresh && !elsewhere.inThread.has(id))
      const wanted = authorReads || Boolean(reached.get(id)?.length)
      if (here && wanted && !elsewhere.byEcho.has(id)) asks.push('open')
    } else if (settles && found.isOpen('open', id)) asks.push('answered')
    lines.push({
      id,
      body,
      authorId,
      sentAt: one.at,
      fresh,
      asks,
      said: `${one.author?.trim() || 'Someone'}: ${words}`,
      at: minute(one.at),
    })
  }
  if (!lines.some(line => line.asks.length)) {
    const left = await moveMark(tx, place, mark, last.seq)
    return left ? { again: 0 } : {}
  }
  await claim(tx, place)
  return { stretch: { mark, lines, lastSeq: last.seq } }
}
