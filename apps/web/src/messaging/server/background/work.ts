/** What ran by itself, and which chats wait to be read (`@rocketflare/shared/background-work`). */
import type { PaginationQuery } from '@rocketflare/kit-contracts/pagination'
import { allTables } from '@rocketflare/kit-sdk/db'
import { NotFoundError } from '@rocketflare/kit-sdk/errors'
import { pageWindow, type RequestCtx } from '@rocketflare/kit-sdk/http'
import { documents } from '@rocketflare/kit-sdk/schema-symbols'
import { EARLIER_ANSWER_JOB } from '@rocketflare/shared/answered-before/index'
import {
  type BackgroundWork,
  type JobSteps,
  type ReadNow,
  STEPS_MAX,
} from '@rocketflare/shared/background-work/index'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import {
  chatFactsSource,
  QUIET_MINUTES,
  READ_CHAT_JOB,
  UNREAD_MAX,
} from '@rocketflare/shared/pause-reading/index'
import { NOTICE_JOB } from '@rocketflare/shared/signals-reading/index'
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  ne,
  not,
  notLike,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { messagingChannels, messagingFactReading } from '../../db/schema'
import { requireOwnerOrAdmin } from '../access'
import { chatFactsOn, FACTS_FEATURE } from '../facts/settings'

/** A name the kit gives a job's span, before its type. */
const JOB = 'invoke_workflow '
const WAITING_MAX = 20
/** A job's `metadata`, as the trace store keeps it. */
const noted = (attributes: Record<string, unknown>, key: string) => {
  const value = attributes[`rocketflare.${key}`]
  return typeof value === 'string' ? value : undefined
}
const suggested = (attributes: Record<string, unknown>) => {
  const value = attributes['rocketflare.decisions']
  return typeof value === 'number' ? value : null
}
const present = (ids: (string | undefined)[]) => [...new Set(ids.filter(id => id !== undefined))]

/** Names of the public channels among these. Any other is private to whoever is in it. */
async function publicNames({ db, tenantId }: RequestCtx, ids: string[]) {
  if (!ids.length) return new Map<string, string>()
  const c = messagingChannels
  const found = await db
    .select({ id: c.id, name: c.name })
    .from(c)
    .where(and(eq(c.tenantId, tenantId), inArray(c.id, ids), eq(c.kind, 'public')))
  return new Map(found.map(({ id, name }) => [id, `#${name}`]))
}

/** Titles of the documents every member may open, and of the public chats read for facts. */
async function openTitles({ db, tenantId }: RequestCtx, ids: string[]) {
  if (!ids.length) return new Map<string, string>()
  const found = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(
      and(
        eq(documents.tenantId, tenantId),
        inArray(documents.id, ids),
        eq(documents.visibility, 'tenant')
      )
    )
  return new Map(found.map(({ id, title }) => [id, title]))
}

async function factCounts({ db, tenantId }: RequestCtx, ids: string[]) {
  if (!ids.length) return new Map<string, number>()
  const { knowledgeFacts: f } = allTables(db)
  const found = await db
    .select({ id: f.documentId, facts: count() })
    .from(f)
    .where(and(eq(f.tenantId, tenantId), inArray(f.documentId, ids)))
    .groupBy(f.documentId)
  return new Map(found.map(({ id, facts }) => [id, facts]))
}

async function waitingChats(ctx: RequestCtx): Promise<BackgroundWork['waiting']> {
  const { db, tenantId } = ctx
  if (!ctx.features.includes(FACTS_FEATURE) || !(await chatFactsOn(db, tenantId))) return []
  const r = messagingFactReading
  const c = messagingChannels
  const readAt: SQL<Date> = sql`case when ${r.unread} >= ${UNREAD_MAX} then ${r.lastMessageAt}
    else ${r.lastMessageAt} + make_interval(mins => ${QUIET_MINUTES}::int) end`
  const found = await db
    .select({
      id: r.placeId,
      channelId: r.channelId,
      channelName: c.name,
      unread: r.unread,
      readAt: readAt.mapWith(r.lastMessageAt),
    })
    .from(r)
    .innerJoin(c, and(eq(c.tenantId, r.tenantId), eq(c.id, r.channelId), eq(c.kind, 'public')))
    .where(and(eq(r.tenantId, tenantId), gt(r.unread, 0)))
    .orderBy(asc(readAt))
    .limit(WAITING_MAX)
  return found.map(one => ({
    ...one,
    channelName: one.channelName ?? '',
    thread: one.id !== one.channelId,
  }))
}

const adminsOnly = (ctx: RequestCtx) =>
  requireOwnerOrAdmin(ctx, 'Only an owner or admin can see background work')

/** The jobs an owner or admin may see here. */
function listedJobs({ db, tenantId }: RequestCtx) {
  const { aiSpans: s } = allTables(db)
  // The kit asks for facts of every text it indexes and stops at once at a conversation: nothing was read.
  const conversation = db
    .select({ one: sql`1` })
    .from(documents)
    .where(
      and(
        eq(documents.tenantId, tenantId),
        sql`${documents.id}::text = ${s.attributes}->>'rocketflare.documentId'`,
        eq(documents.domain, MESSAGING_ID),
        notLike(documents.source, `${chatFactsSource('')}%`)
      )
    )
  return and(
    eq(s.tenantId, tenantId),
    eq(s.kind, 'job'),
    isNull(s.parentSpanId),
    // Asked of every message, and nearly always comes to nothing: listed where it suggested a decision.
    or(
      ne(s.name, `${JOB}${EARLIER_ANSWER_JOB}`),
      sql`${s.attributes}->>'rocketflare.decisions' is not null`
    ),
    // A reading of a private conversation, which names no channel (`noticing/job.ts`): in its trace, and not listed.
    not(
      and(
        eq(s.name, `${JOB}${NOTICE_JOB}`),
        sql`${s.attributes}->>'rocketflare.channelId' is null`
      ) as SQL
    ),
    not(and(eq(s.name, `${JOB}knowledge.extract`), exists(conversation)) as SQL)
  )
}

export async function listBackgroundWork(ctx: RequestCtx, query: PaginationQuery) {
  await adminsOnly(ctx)
  const { db } = ctx
  const { aiSpans: s } = allTables(db)
  const jobs = listedJobs(ctx)
  const { limit, offset } = pageWindow(query)
  const [ran, [counted], waiting] = await Promise.all([
    db
      .select({
        id: s.spanId,
        name: s.name,
        status: s.status,
        startedAt: s.startedAt,
        durationMs: s.durationMs,
        attributes: s.attributes,
      })
      .from(s)
      .where(jobs)
      .orderBy(desc(s.startedAt), desc(s.id))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(s).where(jobs),
    waitingChats(ctx),
  ])
  const work = ran.map(({ name, status, attributes, ...one }) => ({
    ...one,
    type: name.startsWith(JOB) ? name.slice(JOB.length) : name,
    failed: status === 'error',
    documentId: noted(attributes, 'documentId'),
    channelId: noted(attributes, 'channelId'),
    decisions: suggested(attributes),
    later: attributes['rocketflare.later'] === true,
  }))
  const documentIds = present(work.map(one => one.documentId))
  const [channels, titles, facts] = await Promise.all([
    publicNames(ctx, present(work.map(one => one.channelId))),
    openTitles(ctx, documentIds),
    factCounts(ctx, documentIds),
  ])
  return {
    items: work.map(({ documentId, channelId, ...one }) => ({
      ...one,
      about:
        (channelId && channels.get(channelId)) || (documentId && titles.get(documentId)) || null,
      facts:
        one.type === 'knowledge.extract' && documentId && titles.has(documentId)
          ? (facts.get(documentId) ?? 0)
          : null,
    })),
    total: counted?.total ?? 0,
    waiting,
  }
}

/** What one of those jobs did. Written out field by field: a span's attributes, content and error may hold words. */
export async function jobSteps(ctx: RequestCtx, id: string): Promise<JobSteps> {
  await adminsOnly(ctx)
  const { db, tenantId } = ctx
  const { aiSpans: s } = allTables(db)
  const [job] = await db
    .select({ traceId: s.traceId })
    .from(s)
    .where(and(listedJobs(ctx), eq(s.spanId, id)))
  if (!job) throw new NotFoundError('No such job')
  const spans = await db
    .select({
      id: s.spanId,
      parentId: s.parentSpanId,
      kind: s.kind,
      name: s.name,
      model: s.model,
      status: s.status,
      durationMs: s.durationMs,
      inputTokens: s.inputTokens,
      outputTokens: s.outputTokens,
    })
    .from(s)
    .where(and(eq(s.tenantId, tenantId), eq(s.traceId, job.traceId)))
    .orderBy(asc(s.startedAt), asc(s.id))
    .limit(STEPS_MAX + 1)
  const under = (parentId: string, depth: number): JobSteps['steps'] =>
    spans
      .filter(one => one.parentId === parentId)
      .flatMap(({ parentId: _, status, ...one }) => [
        { ...one, depth, failed: status === 'error' },
        ...under(one.id, depth + 1),
      ])
  return { steps: under(id, 0), more: spans.length > STEPS_MAX }
}

/** Read a waiting chat for facts without its pause. The job itself refuses any channel that is not public. */
export async function readNow(ctx: RequestCtx, { channelId, rootId }: ReadNow): Promise<void> {
  await adminsOnly(ctx)
  const { db, tenantId } = ctx
  const [channel] = await db
    .select({ id: messagingChannels.id })
    .from(messagingChannels)
    .where(
      and(
        eq(messagingChannels.tenantId, tenantId),
        eq(messagingChannels.id, channelId),
        eq(messagingChannels.kind, 'public')
      )
    )
  if (!channel) throw new NotFoundError('No such public channel')
  await ctx.enqueue({ type: READ_CHAT_JOB, payload: { channelId, rootId, now: true } })
}
