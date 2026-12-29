/**
 * A channel's decisions (`@rocketflare/shared/decisions/index`). Rows keep ids, never a message's words: what a
 * reader is shown is asked through `mayBeShown` on every read, in the page and in its count alike.
 */
import { pageWindow, type RequestCtx } from '@rocketflare/kit-sdk/http'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  type ChangeDecision,
  DECISION_MARKS_MAX,
  type Decision,
  type DecisionMarks,
  type DecisionQuery,
  messagingDecisionsEntity,
  type RecordDecision,
} from '@rocketflare/shared/decisions/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import { and, count, desc, eq, getTableColumns, inArray, isNull, ne, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingChannels,
  messagingDecisions,
  messagingMessages,
} from '../../db/schema'
import { joinedChannel, readableChannel } from '../access'
import { personColumns } from '../channels/service'
import { isGuest, knownTo, refuseGuest } from '../guests/rules'
import { workspaceNoticing } from '../noticing/settings'
import { mayBeShown, shownMessages } from '../noticing/shown'
import { nudgeReaders } from '../nudges'
import { holdsNow, isOver } from './standing'

const d = messagingDecisions
const m = messagingMessages
const c = messagingChannels

const columns = { ...getTableColumns(d), over: isOver }
type Row = typeof messagingDecisions.$inferSelect & { over: boolean }

const GUESTS_ONLY_READ = 'Guests cannot change the decisions of a channel'

const inChannel = (ctx: RequestCtx, channelId: string) =>
  and(eq(d.tenantId, ctx.tenantId), eq(d.channelId, channelId))

const ofDecision = and(
  eq(m.tenantId, d.tenantId),
  eq(m.channelId, d.channelId),
  eq(m.id, d.messageId)
)

function refuseDirectMessage(ctx: RequestCtx, channel: Pick<MessagingChannelRow, 'kind'>): void {
  if (channel.kind === 'dm')
    ctx.conflict('Direct messages have no decisions list', 'no_decisions_here')
}

/** A person in the channel, no guest: who may record, change and remove. */
async function writer(ctx: RequestCtx): Promise<MessagingChannelRow> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const { channel } = await joinedChannel(ctx, ctx.uuid('id'))
  refuseDirectMessage(ctx, channel)
  refuseGuest(ctx, GUESTS_ONLY_READ)
  return channel
}

/** The rows as this reader gets them. One whose message they may not open is left out. */
async function toDecisions(ctx: RequestCtx, channelId: string, rows: Row[]): Promise<Decision[]> {
  if (!rows.length) return []
  const ids = rows.map(row => row.id)
  const earlierIds = rows.flatMap(row => (row.replacesId ? [row.replacesId] : []))
  const recorders = rows.flatMap(row => (row.recordedByUserId ? [row.recordedByUserId] : []))
  const [earlier, later, people] = await Promise.all([
    earlierIds.length
      ? ctx.db
          .select({ id: d.id, messageId: d.messageId, words: d.words })
          .from(d)
          .where(and(inChannel(ctx, channelId), inArray(d.id, earlierIds), eq(d.state, 'recorded')))
      : [],
    ctx.db
      .select({ replacesId: d.replacesId })
      .from(d)
      .innerJoin(m, ofDecision)
      .where(
        and(
          inChannel(ctx, channelId),
          inArray(d.replacesId, ids),
          eq(d.state, 'recorded'),
          isNull(m.deletedAt)
        )
      ),
    recorders.length
      ? ctx.db
          .select(personColumns(ctx))
          .from(users)
          .where(and(inArray(users.id, recorders), knownTo(ctx, users.id)))
      : [],
  ])
  const shown = await shownMessages(
    ctx,
    [...rows, ...earlier].map(row => row.messageId)
  )
  const replaced = new Set(later.map(row => row.replacesId))
  const earlierById = new Map(earlier.map(row => [row.id, row]))
  const personById = new Map(people.map(person => [person.id, person]))
  return rows.flatMap(row => {
    const message = shown.get(row.messageId)
    if (!message || row.state === 'dismissed') return []
    const before = row.replacesId ? earlierById.get(row.replacesId) : undefined
    const said = before && shown.get(before.messageId)
    const { id, rootId, seq, author, text, sentAt } = message
    return [
      {
        id: row.id,
        channelId,
        state: row.state,
        message: { id, rootId, seq, author, text, sentAt },
        words: row.words,
        recordedBy: (row.recordedByUserId && personById.get(row.recordedByUserId)) || null,
        replaces: before && said ? { id: before.id, text: before.words ?? said.text } : null,
        replaced: replaced.has(row.id),
        lastDay: row.lastDay,
        over: row.over,
      },
    ]
  })
}

export async function listDecisions(
  ctx: RequestCtx,
  query: DecisionQuery
): Promise<{ items: Decision[]; total: number }> {
  const { channel } = await readableChannel(ctx, ctx.uuid('id'))
  refuseDirectMessage(ctx, channel)
  if (query.state === 'suggested') {
    // Never a guest's, and none while the workspace has Echo's noticing off.
    if (isGuest(ctx)) return { items: [], total: 0 }
    if (!(await workspaceNoticing(ctx.db, ctx.tenantId)).decisions) return { items: [], total: 0 }
  }
  const state = query.state === 'holding' ? holdsNow(ctx.db) : eq(d.state, query.state)
  const one = query.id ? eq(d.id, query.id) : undefined
  const where = and(inChannel(ctx, channel.id), state, one, mayBeShown(ctx))
  const { limit, offset } = pageWindow(query)
  const [rows, totals] = await Promise.all([
    ctx.db
      .select({ row: columns })
      .from(d)
      .innerJoin(m, ofDecision)
      .innerJoin(c, and(eq(c.tenantId, m.tenantId), eq(c.id, m.channelId)))
      .where(where)
      .orderBy(desc(d.decidedAt), desc(d.id))
      .limit(limit)
      .offset(offset),
    ctx.db
      .select({ total: count() })
      .from(d)
      .innerJoin(m, ofDecision)
      .innerJoin(c, and(eq(c.tenantId, m.tenantId), eq(c.id, m.channelId)))
      .where(where),
  ])
  const items = await toDecisions(
    ctx,
    channel.id,
    rows.map(one => one.row)
  )
  return { items, total: totals[0]?.total ?? 0 }
}

/** Which messages are a recorded decision, for the mark each has in the conversation. */
export async function markedDecisions(ctx: RequestCtx): Promise<DecisionMarks> {
  const { channel } = await readableChannel(ctx, ctx.uuid('id'))
  refuseDirectMessage(ctx, channel)
  const items = await ctx.db
    .select({
      id: d.id,
      messageId: d.messageId,
      holds: sql<boolean>`coalesce(${holdsNow(ctx.db)}, false)`,
    })
    .from(d)
    .innerJoin(m, ofDecision)
    .innerJoin(c, and(eq(c.tenantId, m.tenantId), eq(c.id, m.channelId)))
    .where(and(inChannel(ctx, channel.id), eq(d.state, 'recorded'), mayBeShown(ctx)))
    .orderBy(desc(d.decidedAt), desc(d.id))
    .limit(DECISION_MARKS_MAX)
  return { items }
}

/**
 * Why `replacesId` cannot be what `id` takes the place of: it is no recorded decision here, it is itself, or
 * following it leads back. `null`: it can. `id` is absent for a decision that does not exist yet.
 */
async function refusal(
  ctx: RequestCtx,
  channelId: string,
  replacesId: string,
  id?: string
): Promise<string | null> {
  const links = await ctx.db
    .select({ id: d.id, state: d.state, replacesId: d.replacesId })
    .from(d)
    .where(inChannel(ctx, channelId))
  const byId = new Map(links.map(one => [one.id, one]))
  if (byId.get(replacesId)?.state !== 'recorded')
    return 'Choose a recorded decision of this channel'
  const seen = new Set<string>()
  let at: string | null = replacesId
  while (at && !seen.has(at)) {
    if (at === id) return 'These decisions would replace each other'
    seen.add(at)
    at = byId.get(at)?.replacesId ?? null
  }
  return null
}

async function assertReplaces(
  ctx: RequestCtx,
  channelId: string,
  replacesId: string,
  id?: string
): Promise<void> {
  const why = await refusal(ctx, channelId, replacesId, id)
  if (why) ctx.badRequest(why, 'bad_replaces')
}

const nudgeDecisions = (ctx: RequestCtx, channel: MessagingChannelRow) =>
  nudgeReaders(ctx, channel, messagingDecisionsEntity(channel.id))

async function answer(ctx: RequestCtx, channelId: string, row: Row | undefined) {
  const [decision] = row ? await toDecisions(ctx, channelId, [row]) : []
  return decision ?? ctx.notFound('Decision not found')
}

export async function recordDecision(ctx: RequestCtx, input: RecordDecision): Promise<Decision> {
  const channel = await writer(ctx)
  const messageId = input.messageId.toLowerCase()
  const message = (await shownMessages(ctx, [messageId])).get(messageId)
  // Echo's own, a deleted one and one hidden from the caller are all absent from `shown`.
  if (message?.channelId !== channel.id) ctx.notFound('Message not found')
  const ofMessage = and(inChannel(ctx, channel.id), eq(d.messageId, messageId))
  const [existing] = await ctx.db.select(columns).from(d).where(ofMessage)
  if (existing?.state === 'recorded') return answer(ctx, channel.id, existing)

  // Left out, a suggestion keeps Echo's guess while it still holds.
  let replacesId = input.replacesId?.toLowerCase() ?? null
  if (replacesId) await assertReplaces(ctx, channel.id, replacesId, existing?.id)
  else if (input.replacesId === undefined && existing?.replacesId)
    replacesId = (await refusal(ctx, channel.id, existing.replacesId, existing.id))
      ? null
      : existing.replacesId

  const set = {
    state: 'recorded' as const,
    words: input.words ?? null,
    recordedByUserId: ctx.userId,
    replacesId,
    lastDay: input.lastDay === undefined ? (existing?.lastDay ?? null) : input.lastDay,
  }
  await ctx.db
    .insert(d)
    .values({
      tenantId: ctx.tenantId,
      channelId: channel.id,
      messageId,
      decidedAt: message.sentAt,
      ...set,
    })
    .onConflictDoUpdate({
      target: [d.tenantId, d.channelId, d.messageId],
      set: { ...set, updatedAt: new Date() },
      // Someone else recorded it just now: theirs stands.
      setWhere: ne(d.state, 'recorded'),
    })
  await nudgeDecisions(ctx, channel)
  const [row] = await ctx.db.select(columns).from(d).where(ofMessage)
  return answer(ctx, channel.id, row)
}

/** The row, when it is in this channel, in one of `states`, and its message is the caller's to open. */
async function ownRow(ctx: RequestCtx, channelId: string, states: Row['state'][]): Promise<Row> {
  const [found] = await ctx.db
    .select({ row: columns })
    .from(d)
    .innerJoin(m, ofDecision)
    .innerJoin(c, and(eq(c.tenantId, m.tenantId), eq(c.id, m.channelId)))
    .where(
      and(
        inChannel(ctx, channelId),
        eq(d.id, ctx.uuid('decisionId')),
        inArray(d.state, states),
        mayBeShown(ctx)
      )
    )
  return found?.row ?? ctx.notFound('Decision not found')
}

export async function changeDecision(ctx: RequestCtx, input: ChangeDecision): Promise<Decision> {
  const channel = await writer(ctx)
  const row = await ownRow(ctx, channel.id, ['recorded'])
  const replacesId = input.replacesId?.toLowerCase()
  if (replacesId) await assertReplaces(ctx, channel.id, replacesId, row.id)
  const [changed] = await ctx.db
    .update(d)
    .set({
      ...(input.words !== undefined && { words: input.words }),
      ...(input.replacesId !== undefined && { replacesId: replacesId ?? null }),
      ...(input.lastDay !== undefined && { lastDay: input.lastDay }),
      updatedAt: new Date(),
    })
    .where(and(inChannel(ctx, channel.id), eq(d.id, row.id), eq(d.state, 'recorded')))
    .returning(columns)
  await nudgeDecisions(ctx, channel)
  return answer(ctx, channel.id, changed)
}

/** Kept as dismissed, so it is not suggested again. */
export async function removeDecision(ctx: RequestCtx): Promise<void> {
  const channel = await writer(ctx)
  const row = await ownRow(ctx, channel.id, ['suggested', 'recorded'])
  await ctx.db
    .update(d)
    .set({
      state: 'dismissed',
      words: null,
      replacesId: null,
      lastDay: null,
      recordedByUserId: null,
      updatedAt: new Date(),
    })
    .where(and(inChannel(ctx, channel.id), eq(d.id, row.id)))
  await nudgeDecisions(ctx, channel)
}
