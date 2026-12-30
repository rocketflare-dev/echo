/**
 * How far each place (a thread, or what is said outside threads) was read for what Echo notices. A send counts itself in
 * the statement that holds the channel (`lockAndTake` in `../store.ts`).
 *
 * Whoever changes both takes the mark's row first and what was found second. So a reading that is being written
 * and an edit or a deletion are wholly before or after each other.
 */
import { and, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm'
import { messagingMessages, messagingNoticeReading } from '../../db/schema'
import { spoken } from '../facts/stretch'
import { type Db, inChannel } from '../store'

const m = messagingMessages
const r = messagingNoticeReading

export interface Place {
  tenantId: string
  channelId: string
  /** `null`: what the conversation says outside threads. */
  rootId: string | null
}

export const placeIdOf = ({ channelId, rootId }: Place) => rootId ?? channelId

const markOf = (place: Place) =>
  and(
    eq(r.tenantId, place.tenantId),
    eq(r.channelId, place.channelId),
    eq(r.placeId, placeIdOf(place))
  )

export const saidIn = ({ tenantId, channelId, rootId }: Place) =>
  and(inChannel(tenantId, channelId), rootId ? eq(m.rootId, rootId) : isNull(m.rootId))

/** A reading claims its place by the mark's `updatedAt`: other than `createdAt`, somebody is asking since then. */
const unclaimed = { updatedAt: sql`${r.createdAt}` }
/** Longer than the calls to the model may take together. One that died is taken over after it. */
export const CLAIM_SECONDS = 150

export async function lockMark(tx: Db, place: Place) {
  const [mark] = await tx.select().from(r).where(markOf(place)).for('update')
  return mark
}
export type Mark = NonNullable<Awaited<ReturnType<typeof lockMark>>>

export const isClaimed = ({ createdAt, updatedAt }: Mark) =>
  updatedAt.getTime() > createdAt.getTime() &&
  Date.now() - updatedAt.getTime() < CLAIM_SECONDS * 1000

export async function claim(tx: Db, place: Place): Promise<void> {
  await tx.update(r).set({ updatedAt: new Date() }).where(markOf(place))
}

/** Read as far as `last`, or to the end with `null`. Answers how many are left. The mark is held. */
export async function moveMark(
  tx: Db,
  place: Place,
  mark: Mark,
  last: number | null
): Promise<number> {
  const [{ top = 0, left = 0 } = {}] = await tx
    .select({
      top: sql<number>`coalesce(max(${m.seq}), 0)::int`,
      left: sql<number>`count(*) filter (where ${m.seq} > ${last ?? 0} and ${m.deletedAt} is null
        and ${m.echoState} is null and ${m.appId} is null
        and ${m.privateToUserId} is null)::int`,
    })
    .from(m)
    .where(saidIn(place))
  const goesOn = last !== null && left > 0
  await tx
    .update(r)
    .set({
      readSeq: goesOn ? last : Math.max(top, mark.readSeq),
      unread: goesOn ? left : 0,
      ...unclaimed,
    })
    .where(markOf(place))
  return goesOn ? left : 0
}

/** The marks a message is under: its own place's, and its thread's when it has one. Held until the commit. */
export const lockMarksOf = (
  tx: Db,
  tenantId: string,
  channelId: string,
  message: { id: string; rootId: string | null }
): Promise<Mark[]> =>
  tx
    .select()
    .from(r)
    .where(
      and(
        eq(r.tenantId, tenantId),
        eq(r.channelId, channelId),
        inArray(r.placeId, message.rootId ? [message.rootId] : [channelId, message.id])
      )
    )
    .orderBy(r.placeId)
    .for('update')

/** Back to `readSeq`, if no more than `most` have been said since. Answers whether there is something to read again. */
export async function rewind(tx: Db, mark: Mark, readSeq: number, most: number): Promise<boolean> {
  if (mark.readSeq <= readSeq) return false
  const { tenantId, channelId, placeId } = mark
  const place = { tenantId, channelId, rootId: placeId === channelId ? null : placeId }
  const [{ unread = 0 } = {}] = await tx
    .select({ unread: sql<number>`count(*)::int` })
    .from(m)
    .where(and(saidIn(place), spoken(tenantId, channelId), sql`${m.seq} > ${readSeq}`) as SQL)
  if (!unread || unread > most) return false
  await tx
    .update(r)
    .set({ readSeq, unread, lastMessageAt: new Date(), ...unclaimed })
    .where(markOf(place))
  return true
}
