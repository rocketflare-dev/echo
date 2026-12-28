/**
 * Writing down what a reading found. The model was asked with no transaction open, so everything it rests on is asked
 * again here: the mark, the switches, who is in the conversation, and that each message still says what was read.
 * Only ids are kept. Running it twice writes nothing more.
 */
import { QUIET_MINUTES } from '@rocketflare/shared/pause-reading/index'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { messagingDecisions, messagingHomeItems, messagingMessages } from '../../db/schema'
import { type Db, inChannel } from '../store'
import { shareSwitches } from './locks'
import { lockMark, moveMark, type Place } from './marks'
import type { Gone } from './note'
import { type Asked, STILL_OPEN, YES } from './questions'
import { homeReaders, workspaceNoticing } from './settings'
import { type Conversation, putTo, type Stretch, type StretchLine } from './stretch'

const h = messagingHomeItems
const d = messagingDecisions

type Item = Pick<typeof h.$inferInsert, 'userId' | 'kind' | 'messageId'>

export interface Found {
  /** The model's answer to what was asked of a line: how likely it is a yes. */
  chance: (line: number, asked: Asked) => number
  /** Echo's guess for a decision, by its message. */
  replaces: ReadonlyMap<string, string>
}

/** Whether each message still says what was read, says something else, or is gone. */
async function asTheyAreNow(tx: Db, place: Place, lines: readonly StretchLine[]) {
  const m = messagingMessages
  const ids = lines.map(line => line.id)
  const now = await tx
    .select({ id: m.id, body: m.body, deletedAt: m.deletedAt })
    .from(m)
    .where(and(inChannel(place.tenantId, place.channelId), inArray(m.id, ids)))
  const byId = new Map(now.map(one => [one.id, one]))
  return (line: StretchLine): 'same' | 'edited' | 'gone' => {
    const one = byId.get(line.id)
    if (!one || one.deletedAt) return 'gone'
    // Not `rev`: a reply or a reaction moves that too.
    return one.body === line.body ? 'same' : 'edited'
  }
}

export async function keepFound(
  tx: Db,
  channel: Conversation,
  place: Place,
  { mark: seen, lines, lastSeq }: Stretch,
  { chance, replaces }: Found
): Promise<Gone & { again?: number }> {
  const { tenantId, channelId } = place
  const nothing: Gone = { userIds: [], decisions: false }
  const mark = await lockMark(tx, place)
  // Read by somebody else meanwhile, or an edit sent it back: that one has a job of its own.
  if (!mark || mark.readSeq !== seen.readSeq) return nothing
  const now = await asTheyAreNow(tx, place, lines)
  if (lines.some(line => line.fresh && now(line) === 'edited'))
    return { ...nothing, again: QUIET_MINUTES * 60 }

  const those = (asked: Asked, yes: (p: number) => boolean) =>
    lines.filter(
      (line, i) => line.asks.includes(asked) && now(line) === 'same' && yes(chance(i, asked))
    )
  const sure = (p: number) => p >= YES
  const promises = those('promise', sure)
  const questions = those('open', sure)
  const decided = those('decision', sure)
  const done = those('done', sure)
  const answered = those('answered', p => p < STILL_OPEN)

  const readersNow = async () => new Set(await homeReaders(tx, tenantId, channelId))
  const itemsFor = async (readers: ReadonlySet<string>): Promise<Item[]> => {
    const reached = await putTo(tx, tenantId, channel, questions, readers)
    const own = (found: StretchLine[], kind: 'promise' | 'waiting') =>
      found.flatMap(({ id, authorId }) =>
        authorId && readers.has(authorId) ? [{ userId: authorId, kind, messageId: id }] : []
      )
    return [
      ...own(promises, 'promise'),
      ...own(questions, 'waiting'),
      ...questions.flatMap(({ id }) =>
        (reached.get(id) ?? []).map(userId => ({ userId, kind: 'asked' as const, messageId: id }))
      ),
    ]
  }
  const mayGet = promises.length || questions.length ? await itemsFor(await readersNow()) : []
  await shareSwitches(tx, tenantId, {
    userIds: [...new Set(mayGet.map(one => one.userId))],
    decisions: decided.length > 0,
  })
  // Asked again now that no switch can move until this is written.
  const still = mayGet.length ? await readersNow() : new Set<string>()
  const items = mayGet.filter(one => still.has(one.userId))
  const suggests =
    decided.length > 0 &&
    channel.kind === 'public' &&
    (await workspaceNoticing(tx, tenantId)).decisions

  const told = new Set<string>()
  if (items.length) {
    const added = await tx
      .insert(h)
      .values(items.map(one => ({ tenantId, channelId, ...one })))
      .onConflictDoNothing()
      .returning({ userId: h.userId })
    for (const { userId } of added) told.add(userId)
  }
  const settle = async (found: StretchLine[], kinds: Item['kind'][]) => {
    if (!found.length) return
    const ids = found.map(line => line.id)
    const settled = await tx
      .update(h)
      .set({ settledAt: new Date() })
      .where(
        and(
          eq(h.tenantId, tenantId),
          eq(h.channelId, channelId),
          inArray(h.messageId, ids),
          inArray(h.kind, kinds),
          isNull(h.doneAt),
          isNull(h.settledAt)
        )
      )
      .returning({ userId: h.userId })
    for (const { userId } of settled) told.add(userId)
  }
  await settle(done, ['promise'])
  await settle(answered, ['waiting', 'asked'])

  const suggested = suggests
    ? await tx
        .insert(d)
        .values(
          decided.map(({ id, sentAt }) => ({
            tenantId,
            channelId,
            messageId: id,
            state: 'suggested' as const,
            decidedAt: sentAt,
            replacesId: replaces.get(id) ?? null,
          }))
        )
        // One a person recorded, or dismissed, stays as it is.
        .onConflictDoNothing()
        .returning({ id: d.id })
    : []
  const left = await moveMark(tx, place, mark, lastSeq)
  return {
    userIds: [...told],
    decisions: suggested.length > 0,
    ...(left > 0 && { again: 0 }),
  }
}
