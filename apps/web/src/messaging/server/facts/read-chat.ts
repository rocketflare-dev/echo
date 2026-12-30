/**
 * `messaging.read-chat`: read what a public channel said, once it has gone quiet
 * (`@rocketflare/shared/pause-reading`).
 *
 * One place (a thread, or what is said outside threads) at a time: runs take turns by an advisory lock
 * held to the commit. This writes the stretch down and marks it read; the kit's own `knowledge.extract`
 * then reads the facts, with its daily limit, its retries and its checks. Whether the channel is public
 * and the workspace still wants this is asked here again, never taken from who queued it.
 */
import { tenantDatabase, transaction } from '@rocketflare/kit-sdk/db'
import { type JobCtx, type JobHandler, jobCtx } from '@rocketflare/kit-sdk/jobs'
import { tenants } from '@rocketflare/kit-sdk/schema-symbols'
import {
  READ_CHAT_JOB,
  type ReadChatPayload,
  UNREAD_MAX,
} from '@rocketflare/shared/pause-reading/index'
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm'
import {
  messagingChannels,
  messagingFactReading,
  messagingFactStretches,
  messagingMessages,
} from '../../db/schema'
import { type JobOutcome, recordJob } from '../background/record'
import { type Db, inChannel } from '../store'
import { apart, QUIET_MS, untilGap } from './gap'
import { FACTS_FEATURE } from './settings'
import { forgetStretches, keepStretch, selectSpoken, stillOn, taught } from './stretch'

const m = messagingMessages
const r = messagingFactReading
const s = messagingFactStretches

interface ToExtract {
  documentId: string
  contentHash: string
}
interface Outcome {
  extract: ToExtract[]
  /** Look at this place again, after so many seconds. */
  again?: number
}

type Place = ReadChatPayload & { placeId: string; name: string }

const takeTurn = (tx: Db, placeId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`facts:${placeId}`}, 0))`)

/** What is unread, if it is time. A thread goes on in one stretch until that is full. */
async function readNew(tx: Db, tenantId: string, place: Place): Promise<Outcome> {
  const { channelId, rootId, placeId, name } = place
  const mine = and(eq(r.tenantId, tenantId), eq(r.channelId, channelId), eq(r.placeId, placeId))
  const [reading] = await tx.select().from(r).where(mine).for('update')
  if (!reading || reading.unread === 0) return { extract: [] }
  const quietFor = Date.now() - reading.lastMessageAt.getTime()
  if (!place.now && quietFor < QUIET_MS && reading.unread < UNREAD_MAX)
    return { extract: [], again: Math.ceil((QUIET_MS - quietFor) / 1000) }

  const here = and(taught(tenantId, channelId), rootId ? eq(m.rootId, rootId) : isNull(m.rootId))
  const unread = await selectSpoken(tx, and(here, gt(m.seq, reading.readSeq)))
    .orderBy(asc(m.seq))
    .limit(UNREAD_MAX)
  const next = rootId ? unread : untilGap(unread)
  const last = next.at(-1)
  const [{ top = 0, left = 0 } = {}] = await tx
    .select({
      top: sql<number>`coalesce(max(${m.seq}), 0)::int`,
      left: sql<number>`count(*) filter (where ${m.seq} > ${last?.seq ?? 0} and ${m.deletedAt} is null and ${m.echoState} is null and ${m.appId} is null and not ${m.byGuest})::int`,
    })
    .from(m)
    .where(and(inChannel(tenantId, channelId), rootId ? eq(m.rootId, rootId) : isNull(m.rootId)))
  await tx
    .update(r)
    .set({
      readSeq: last && left ? last.seq : Math.max(top, reading.readSeq),
      unread: last ? left : 0,
    })
    .where(mine)
  if (!last || !next[0]) return { extract: [] }

  const root = rootId
    ? await selectSpoken(tx, and(taught(tenantId, channelId), eq(m.id, rootId)))
    : []
  const [before] = await tx
    .select()
    .from(s)
    .where(
      and(
        eq(s.tenantId, tenantId),
        eq(s.channelId, channelId),
        eq(s.placeId, placeId),
        eq(s.asked, false)
      )
    )
    .orderBy(desc(s.lastSeq))
    .limit(1)
  const earlier = before
    ? await selectSpoken(
        tx,
        and(here, gt(m.seq, before.firstSeq - 1), lte(m.seq, before.lastSeq))
      ).orderBy(asc(m.seq))
    : []
  const previous = earlier.at(-1)
  const goesOn =
    before &&
    previous &&
    earlier.length + next.length <= UNREAD_MAX &&
    (rootId || !apart(previous, next[0]))
  const said = [...root, ...(goesOn ? earlier : []), ...next]
  const kept = await keepStretch(
    tx,
    tenantId,
    name,
    {
      ...(goesOn && { id: before.id }),
      channelId,
      placeId,
      firstSeq: goesOn ? before.firstSeq : next[0].seq,
      lastSeq: last.seq,
    },
    said
  )
  return { extract: [kept], ...(left && { again: 0 }) }
}

/** Stretches with a message that was changed since: written down again, and read again. */
async function readChanged(tx: Db, tenantId: string, place: Place): Promise<ToExtract[]> {
  const { channelId, rootId, placeId, name } = place
  const due = await tx
    .select()
    .from(s)
    .where(
      and(
        eq(s.tenantId, tenantId),
        eq(s.channelId, channelId),
        eq(s.placeId, placeId),
        isNotNull(s.dueRev)
      )
    )
    .for('update')
  const extract: ToExtract[] = []
  for (const one of due) {
    const ids = one.lines.map(line => line.messageId)
    const said = ids.length
      ? await selectSpoken(tx, and(taught(tenantId, channelId), inArray(m.id, ids))).orderBy(
          // Its original first: a reply's `seq` counts inside the thread alone.
          sql`${m.rootId} is not null`,
          asc(m.seq)
        )
      : []
    // The original alone says nothing the channel's own stretch does not.
    if (!said.some(message => !rootId || message.rootId || one.asked)) {
      await forgetStretches(tx, tenantId, eq(s.id, one.id))
      continue
    }
    if (one.asked) {
      // Only what a person asked for is ever in it: what its message no longer says goes.
      const { keepFactsStillSaid } = await import('@rocketflare/kit-ai/knowledge/facts/given-facts')
      const { id, firstSeq, lastSeq } = one
      const kept = await keepStretch(
        tx,
        tenantId,
        name,
        { id, channelId, placeId, firstSeq, lastSeq },
        said
      )
      await keepFactsStillSaid(tx, tenantId, kept.documentId, kept.text)
      continue
    }
    const { id, firstSeq, lastSeq } = one
    extract.push(
      await keepStretch(tx, tenantId, name, { id, channelId, placeId, firstSeq, lastSeq }, said)
    )
  }
  return extract
}

export async function readChat(
  ctx: JobCtx,
  tenantId: string,
  channel: { name: string | null },
  payload: ReadChatPayload,
  say: (outcome: JobOutcome) => void = () => {}
): Promise<void> {
  const { channelId, rootId } = payload
  const place: Place = { ...payload, placeId: rootId ?? channelId, name: channel.name ?? '' }
  const available = (await ctx.features(tenantId)).includes(FACTS_FEATURE)
  const { extract, again } = await transaction(ctx.db, async (tx): Promise<Outcome> => {
    await takeTurn(tx, place.placeId)
    if (!available || !(await stillOn(tx, tenantId))) {
      // Passed over for good: what is said while it is off is never read later.
      await tx
        .delete(r)
        .where(
          and(eq(r.tenantId, tenantId), eq(r.channelId, channelId), eq(r.placeId, place.placeId))
        )
      return { extract: [] }
    }
    const changed = await readChanged(tx, tenantId, place)
    const fresh = await readNew(tx, tenantId, place)
    return { ...fresh, extract: [...changed, ...fresh.extract] }
  })
  if (again && !extract.length) say({ later: true })
  const newest = new Map(extract.map(one => [one.documentId, one]))
  for (const { documentId, contentHash } of newest.values())
    await ctx.enqueue({
      type: 'knowledge.extract',
      payload: { tenantId, documentId, contentHash },
    })
  if (again !== undefined)
    await ctx.enqueue({ type: READ_CHAT_JOB, payload }, { delaySeconds: again })
}

/** The payload names no workspace, so the channel says which: every query after is that one's. */
export const handleReadChat: JobHandler<typeof READ_CHAT_JOB> = async (job, raw) => {
  const ctx = jobCtx(raw)
  const [channel] = await ctx.db
    .select({
      tenantId: messagingChannels.tenantId,
      kind: messagingChannels.kind,
      name: messagingChannels.name,
    })
    .from(messagingChannels)
    .innerJoin(
      tenants,
      and(eq(tenants.id, messagingChannels.tenantId), eq(tenants.status, 'active'))
    )
    .where(eq(messagingChannels.id, job.payload.channelId))
  if (channel?.kind !== 'public') return
  const { tenantId } = channel
  await recordJob(raw, READ_CHAT_JOB, { tenantId, channelId: job.payload.channelId }, say =>
    readChat({ ...ctx, db: tenantDatabase(ctx.db, tenantId) }, tenantId, channel, job.payload, say)
  )
}
