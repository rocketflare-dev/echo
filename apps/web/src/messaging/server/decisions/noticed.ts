/**
 * A decision noticed in one message as it is sent, and suggested under it. Whether it is one is asked with the look for a
 * question (`firstLook` in `../earlier-answers/steps.ts`), of the workspace's own decision model. Public channels alone,
 * threads too, while the workspace has it on. Only ids are kept, and nothing is suggested twice.
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import { nudgeEntity } from '@rocketflare/kit-sdk/events'
import type { JobCtx } from '@rocketflare/kit-sdk/jobs'
import { stepRealtime } from '@rocketflare/kit-sdk/realtime-step'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import type { EarlierAnswerPayload } from '@rocketflare/shared/answered-before/index'
import { and, desc, eq, isNull, lt } from 'drizzle-orm'
import { messagingChannels, messagingDecisions, messagingMessages } from '../../db/schema'
import type { Decide } from '../earlier-answers/steps'
import { sinceGap } from '../facts/gap'
import { selectSpoken, spoken, taught } from '../facts/stretch'
import { shareSwitches } from '../noticing/locks'
import { nudgeNoticed } from '../noticing/nudge'
import { workspaceNoticing } from '../noticing/settings'
import { plainText } from '../search/text'
import type { Db } from '../store'
import { lastDayOf } from './last-day'
import { holdsNow } from './standing'

const m = messagingMessages
const d = messagingDecisions
const c = messagingChannels

/** Lines before it that say what it is about: "ok, blue it is". */
const BEFORE_MAX = 3
const WORDS_MAX = 1000
/** The newest decisions a new one is held against. */
const EARLIER_MAX = 20
const REPLACES_MIN = 0.6

/** A message that may be a decision, and what was said just before it. */
export interface Undecided {
  id: string
  /** As it is stored. */
  body: string
  at: Date
  from: string
  text: string
  before: string[]
}

const stillThere = (tenantId: string, { channelId, messageId }: EarlierAnswerPayload) =>
  and(taught(tenantId, channelId), eq(m.id, messageId))
const isPublic = (tenantId: string, channelId: string) =>
  and(eq(c.tenantId, tenantId), eq(c.id, channelId), eq(c.kind, 'public'))

/** `null` where it is off, or the message is private, gone, or was suggested, recorded or dismissed before. */
export async function undecided(
  db: Db,
  tenantId: string,
  place: EarlierAnswerPayload
): Promise<Undecided | null> {
  const { channelId, messageId } = place
  const [found] = await db
    .select({
      id: m.id,
      rootId: m.rootId,
      seq: m.seq,
      body: m.body,
      at: m.createdAt,
      author: users.name,
    })
    .from(m)
    .leftJoin(users, eq(users.id, m.authorUserId))
    .innerJoin(c, isPublic(tenantId, channelId))
    .leftJoin(d, and(eq(d.tenantId, tenantId), eq(d.channelId, channelId), eq(d.messageId, m.id)))
    .where(and(stillThere(tenantId, place), isNull(d.id)))
  if (!found || !(await workspaceNoticing(db, tenantId)).decisions) return null
  const { rootId, seq, body, at, author } = found
  const here = rootId ? eq(m.rootId, rootId) : isNull(m.rootId)
  const newest = await selectSpoken(db, and(taught(tenantId, channelId), here, lt(m.seq, seq)))
    .orderBy(desc(m.seq))
    .limit(BEFORE_MAX)
  const said = newest.reverse()
  // Replies are numbered apart from the message they are under, which says what the thread is about.
  const root = rootId
    ? await selectSpoken(db, and(taught(tenantId, channelId), eq(m.id, rootId)))
    : []
  const lines = rootId
    ? [...root, ...said.slice(-(BEFORE_MAX - root.length))]
    : sinceGap([...said.map(({ body, author, at }) => ({ body, author, at })), found]).slice(0, -1)
  const asText = await plainText(db, tenantId, [body, ...lines.map(one => one.body)])
  const words = (one: string) => asText(one).replace(/\s+/g, ' ').trim().slice(0, WORDS_MAX)
  const text = words(body)
  if (!text) return null
  const before = lines.flatMap(one => {
    const line = words(one.body)
    return line ? [`${one.author?.trim() || 'Someone'}: ${line}`] : []
  })
  return { id: messageId, body, at, from: author?.trim() || 'Someone', text, before }
}

/** The newest decisions of the channel that still hold, for a new one to take the place of. */
async function decisionsThatHold(
  db: Db,
  tenantId: string,
  channelId: string
): Promise<{ id: string; text: string }[]> {
  const found = await db
    .select({ id: d.id, words: d.words, body: m.body })
    .from(d)
    .innerJoin(m, and(spoken(tenantId, channelId), eq(m.id, d.messageId)))
    .where(and(eq(d.tenantId, tenantId), eq(d.channelId, channelId), holdsNow(db)))
    .orderBy(desc(d.decidedAt), desc(d.id))
    .limit(EARLIER_MAX)
  const asText = await plainText(
    db,
    tenantId,
    found.map(one => one.body)
  )
  return found.flatMap(({ id, words, body }) => {
    const text = (words ?? asText(body)).replace(/\s+/g, ' ').trim().slice(0, WORDS_MAX)
    return text ? [{ id, text }] : []
  })
}

/** Which earlier decision this one takes the place of. `null`: none, or no answer came. */
async function whichReplaced(
  decide: Decide,
  { text, before }: Undecided,
  earlier: readonly { id: string; text: string }[]
): Promise<string | null> {
  if (!earlier.length) return null
  const answers = await decide({
    state: {
      new_decision: text,
      said_just_before: before,
      earlier_decisions: earlier.map(one => one.text),
    },
    questions: {
      which: {
        type: 'choice',
        instructions:
          'Which earlier decision no longer holds because of the new one? It must settle the very same question differently.',
        criteria: {
          none: 'None: the new decision is about another matter, customer or occasion',
          ...Object.fromEntries(earlier.map(one => [one.id, one.text])),
        },
      },
    },
  })
  const chances = answers?.which?.probabilities ?? {}
  const best = earlier
    .map(({ id }) => ({ id, chance: chances[id] ?? 0 }))
    .sort((a, b) => b.chance - a.chance)[0]
  return best && best.chance >= REPLACES_MIN ? best.id : null
}

/** Under the message, for everyone in the channel. Answers whether it was: the words, the channel or the switch may have changed meanwhile. */
export async function suggestDecision(
  ctx: Pick<JobCtx, 'db' | 'platform'> & { tenantId: string },
  decide: Decide,
  channelId: string,
  message: Undecided
): Promise<boolean> {
  const { db, platform, tenantId } = ctx
  const earlier = await decisionsThatHold(db, tenantId, channelId)
  const replacesId = await whichReplaced(decide, message, earlier)
  const lastDay = await lastDayOf(decide, message, earlier.find(one => one.id === replacesId)?.text)
  const added = await transaction(db, async tx => {
    // Whoever turns the switch off waits for this, and then deletes it.
    await shareSwitches(tx, tenantId, { userIds: [], decisions: true })
    if (!(await workspaceNoticing(tx, tenantId)).decisions) return []
    // An edit or a deletion waits for this too, and takes the suggestion with it.
    const [now] = await tx
      .select({ body: m.body })
      .from(m)
      .innerJoin(c, isPublic(tenantId, channelId))
      .where(stillThere(tenantId, { channelId, messageId: message.id }))
      .for('share', { of: m })
    if (now?.body !== message.body) return []
    return tx
      .insert(d)
      .values({
        tenantId,
        channelId,
        messageId: message.id,
        state: 'suggested',
        decidedAt: message.at,
        replacesId,
        lastDay,
      })
      .onConflictDoNothing()
      .returning({ id: d.id })
  })
  if (!added.length) return false
  const step = stepRealtime(platform.realtime)
  const nudge = (entity: string) => nudgeEntity(step.realtime, tenantId, entity)
  await nudgeNoticed(
    { db, tenantId, realtime: step.realtime, nudge },
    { id: channelId, kind: 'public', isCommunity: false },
    { userIds: [], decisions: true }
  )
  await step.settle()
  return true
}
