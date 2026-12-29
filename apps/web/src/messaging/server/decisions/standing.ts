/**
 * Which recorded decisions still hold, for whatever answers a question: one that a later one took the place of, or that is over, is no answer,
 * however near its words are. Ids alone and no rule of who reads them: a caller asks only of channels its reader may open, and reads the
 * messages by its own reach.
 */
import { and, asc, eq, inArray, isNull, not, notExists, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { messagingDecisions, messagingMessages } from '../../db/schema'
import type { Db } from '../store'

const d = messagingDecisions
const m = messagingMessages

/** Its last day has ended in every time zone. For a query with `messaging_decisions` in its `from`. */
export const isOver = sql<boolean>`coalesce(${d.lastDay} < (now() at time zone 'utc' - interval '12 hours')::date, false)`

/** Recorded, not over, and with no later one in its place. For a query with `messaging_decisions` in its `from`. */
export function holdsNow(db: Db) {
  const later = alias(messagingDecisions, 'later')
  const itsMessage = alias(messagingMessages, 'later_message')
  return and(
    eq(d.state, 'recorded'),
    not(isOver),
    notExists(
      db
        .select({ one: sql`1` })
        .from(later)
        .innerJoin(
          itsMessage,
          and(eq(itsMessage.tenantId, later.tenantId), eq(itsMessage.id, later.messageId))
        )
        .where(
          and(
            eq(later.tenantId, d.tenantId),
            eq(later.channelId, d.channelId),
            eq(later.replacesId, d.id),
            eq(later.state, 'recorded'),
            isNull(itsMessage.deletedAt)
          )
        )
    )
  )
}

export interface Recorded {
  messageId: string
  channelId: string
  rootId: string | null
  /** A person's own words for it. */
  words: string | null
  at: Date
  /** The message of the decision that holds in its place. `null`: it holds itself. */
  replacedBy: string | null
  /** The message of the decision it took the place of. */
  replaces: string | null
  lastDay: string | null
  over: boolean
}

/** Every recorded decision of these channels by its message, the oldest first. A suggestion is no decision yet, and changes nothing. */
export async function recordedIn(
  db: Db,
  tenantId: string,
  channelIds: readonly string[]
): Promise<Map<string, Recorded>> {
  if (!channelIds.length) return new Map()
  const rows = await db
    .select({
      id: d.id,
      messageId: d.messageId,
      channelId: d.channelId,
      rootId: m.rootId,
      words: d.words,
      at: d.decidedAt,
      replacesId: d.replacesId,
      lastDay: d.lastDay,
      over: isOver,
    })
    .from(d)
    .innerJoin(
      m,
      and(eq(m.tenantId, d.tenantId), eq(m.channelId, d.channelId), eq(m.id, d.messageId))
    )
    .where(
      and(
        eq(d.tenantId, tenantId),
        inArray(d.channelId, [...new Set(channelIds)]),
        eq(d.state, 'recorded'),
        isNull(m.deletedAt)
      )
    )
    .orderBy(asc(d.decidedAt), asc(d.id))
  const byId = new Map(rows.map(row => [row.id, row]))
  // Where two took the place of one, the later counts.
  const next = new Map(
    rows.flatMap(row => (row.replacesId ? [[row.replacesId, row] as const] : []))
  )
  const lastAfter = (id: string) => {
    const seen = new Set([id])
    let last = next.get(id)
    while (last && !seen.has(last.id)) {
      seen.add(last.id)
      const after = next.get(last.id)
      if (!after || seen.has(after.id)) break
      last = after
    }
    return last?.messageId ?? null
  }
  return new Map(
    rows.map(({ id, replacesId, ...row }) => [
      row.messageId,
      {
        ...row,
        replacedBy: lastAfter(id),
        replaces: byId.get(replacesId ?? '')?.messageId ?? null,
      },
    ])
  )
}
