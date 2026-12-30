/**
 * Reports, within one workspace (the promises are the header of `@rocketflare/shared/reports/index`).
 * A report keeps its own copy of the message, so nothing here opens a conversation: whoever settles it
 * reads the copy, and `remove_message` deletes by the report's ids.
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import { BadRequestError } from '@rocketflare/kit-sdk/errors'
import { nudgeUsers, realtimeEvent } from '@rocketflare/kit-sdk/events'
import { pageWindow, type RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import type { Person } from '@rocketflare/shared/channels/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import {
  type CreateReport,
  MESSAGING_REPORTS_ENTITY,
  type Report,
  type ReportPage,
  type ReportReason,
  type ReportReceipt,
  type ReportsQuery,
  reasonsFor,
  type SettleReport,
} from '@rocketflare/shared/reports/index'
import { and, count, desc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm'
import { messagingMessages, messagingReports, type ReportedMessage } from '../../db/schema'
import {
  belongsToWorkspace,
  readableChannel,
  requireOwnerOrAdmin,
  requireWorkspaceMember,
} from '../access'
import { openToMembers, shownKind } from '../community/open'
import { toMessage } from '../extras'
import { knownTo } from '../guests/rules'
import { afterErase, eraseReportedMessage } from '../messages/service'
import { type Db, findMessage } from '../store'
import { moderatorsOf, sendReportEmails, writeReportedEmails, writeSettledEmails } from './email'

const reports = messagingReports

export type ReportRow = typeof reports.$inferSelect

/** A report about the caller is not theirs to see, whatever their role. */
export const notAbout = (userId: string) =>
  or(isNull(reports.aboutUserId), ne(reports.aboutUserId, userId))

export const withStatus = (status: ReportsQuery['status']) =>
  status === 'open' ? isNull(reports.settledAt) : isNotNull(reports.settledAt)

export const newestFirst = (status: ReportsQuery['status']) => [
  desc(status === 'open' ? reports.createdAt : reports.settledAt),
  desc(reports.id),
]

/** Rows as the API answers them. The rows are ones the caller has already been let see. */
export async function toReports(db: Db, rows: ReportRow[]): Promise<Report[]> {
  if (!rows.length) return []
  const userIds = rows.flatMap(row =>
    [row.reporterUserId, row.aboutUserId, row.settledByUserId].filter(id => id !== null)
  )
  const messageIds = rows.flatMap(row => row.messageId ?? [])
  const m = messagingMessages
  const [people, there] = await Promise.all([
    userIds.length
      ? db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            avatarUrl: users.avatarUrl,
          })
          .from(users)
          .where(inArray(users.id, [...new Set(userIds)]))
      : [],
    messageIds.length
      ? db
          .select({ id: m.id })
          .from(m)
          .where(
            and(
              inArray(m.tenantId, [...new Set(rows.map(row => row.tenantId))]),
              inArray(m.id, messageIds),
              isNull(m.deletedAt)
            )
          )
      : [],
  ])
  const byId = new Map<string, Person>(people.map(person => [person.id, person]))
  const person = (id: string | null) => (id ? (byId.get(id) ?? null) : null)
  const removable = new Set(there.map(row => row.id))
  return rows.map(row => ({
    id: row.id,
    kind: row.kind,
    reason: row.reason,
    note: row.note,
    at: row.createdAt,
    reporter: person(row.reporterUserId),
    about: person(row.aboutUserId),
    ...(row.message && {
      message: {
        ...row.message,
        sentAt: new Date(row.message.sentAt),
        removable: removable.has(row.messageId ?? ''),
      },
    }),
    settled:
      row.outcome && row.settledAt
        ? { outcome: row.outcome, at: row.settledAt, by: person(row.settledByUserId) }
        : null,
  }))
}

/** To the owners and admins who may see it, and nobody else. */
async function nudgeModerators(ctx: RequestCtx, aboutUserId: string | null): Promise<void> {
  const people = await moderatorsOf(ctx.db, ctx.tenantId, aboutUserId)
  if (people.length)
    nudgeUsers(
      ctx.realtime,
      people.map(person => person.id),
      realtimeEvent('entity.changed', ctx.tenantId, { entity: MESSAGING_REPORTS_ENTITY })
    )
}

type Subject = Pick<ReportRow, 'kind' | 'aboutUserId' | 'channelId' | 'messageId' | 'message'>

/** The message as the caller reads it, and nothing they cannot. */
async function reportedMessage(
  ctx: RequestCtx,
  channelId: string,
  messageId: string
): Promise<Subject> {
  const { channel } = await readableChannel(ctx, channelId)
  const found = await findMessage(ctx.db, ctx, channelId, messageId)
  const { privateToUserId, deletedAt, echoState } = found.message
  if (deletedAt || (privateToUserId && privateToUserId !== ctx.userId))
    ctx.notFound('Message not found')
  if (!echoState && found.message.authorUserId === ctx.userId)
    throw new BadRequestError('You cannot report yourself', 'own_report')
  const seen = await toMessage(ctx.db, ctx, found)
  const message: ReportedMessage = {
    body: seen.body,
    ...(seen.app && { app: seen.author?.name ?? '' }),
    mentions: seen.mentions,
    files: seen.files.map(file => file.name),
    sentAt: seen.createdAt.toISOString(),
    place: shownKind(channel),
    channelName: openToMembers(channel) ? channel.name : null,
  }
  return {
    kind: echoState ? 'echo' : 'message',
    aboutUserId: echoState ? null : found.message.authorUserId,
    channelId,
    messageId,
    message,
  }
}

async function reportedPerson(ctx: RequestCtx, userId: string): Promise<Subject> {
  if (userId === ctx.userId) throw new BadRequestError('You cannot report yourself', 'own_report')
  const [member] = await ctx.db
    .select({ userId: tenantUsers.userId })
    .from(tenantUsers)
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        eq(tenantUsers.userId, userId),
        belongsToWorkspace,
        knownTo(ctx, tenantUsers.userId)
      )
    )
  if (!member) ctx.notFound('Person not found')
  return { kind: 'person', aboutUserId: userId, channelId: null, messageId: null, message: null }
}

/** `created: false`: they had it open already, so nobody is told again. */
export async function createReport(
  ctx: RequestCtx,
  input: CreateReport & { note: string; reason: ReportReason }
): Promise<ReportReceipt & { created: boolean }> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  await requireWorkspaceMember(ctx)
  const subject =
    input.kind === 'message'
      ? await reportedMessage(ctx, input.channelId, input.messageId)
      : await reportedPerson(ctx, input.userId)
  if (!reasonsFor(subject.kind === 'echo').includes(input.reason))
    throw new BadRequestError('That reason is for an answer of Echo’s', 'reason_not_offered')

  const made = await transaction(ctx.db, async tx => {
    const [row] = await tx
      .insert(reports)
      .values({
        ...subject,
        tenantId: ctx.tenantId,
        reason: input.reason,
        note: input.note,
        reporterUserId: ctx.userId,
      })
      .onConflictDoNothing()
      .returning({ id: reports.id })
    if (!row) return null
    const emails = await writeReportedEmails(tx, ctx, {
      reason: input.reason,
      reporterUserId: ctx.userId,
      aboutUserId: subject.aboutUserId,
    })
    return { id: row.id, emails }
  })

  if (!made) {
    const [open] = await ctx.db
      .select({ id: reports.id })
      .from(reports)
      .where(
        and(
          eq(reports.tenantId, ctx.tenantId),
          eq(reports.reporterUserId, ctx.userId),
          isNull(reports.settledAt),
          subject.messageId
            ? eq(reports.messageId, subject.messageId)
            : and(eq(reports.kind, 'person'), eq(reports.aboutUserId, subject.aboutUserId ?? ''))
        )
      )
    // Settled between the two: a second go makes a new one.
    if (!open) ctx.conflict('Please try again', 'report_changed')
    return { id: open.id, created: false }
  }
  sendReportEmails(ctx, made.emails)
  ctx.defer(() => nudgeModerators(ctx, subject.aboutUserId))
  return { id: made.id, created: true }
}

const requireModerator = (ctx: RequestCtx) =>
  requireOwnerOrAdmin(
    ctx,
    'Only this workspace’s owners and admins can see reports',
    'moderators_only'
  )

export async function listReports(ctx: RequestCtx, query: ReportsQuery): Promise<ReportPage> {
  await requireModerator(ctx)
  const where = and(
    eq(reports.tenantId, ctx.tenantId),
    withStatus(query.status),
    notAbout(ctx.userId)
  )
  const { limit, offset } = pageWindow(query)
  const [rows, [all]] = await Promise.all([
    ctx.db
      .select()
      .from(reports)
      .where(where)
      .orderBy(...newestFirst(query.status))
      .limit(limit)
      .offset(offset),
    ctx.db.select({ total: count() }).from(reports).where(where),
  ])
  return ctx.page(await toReports(ctx.db, rows), all?.total ?? 0, query)
}

const OUTCOMES = {
  dismiss: 'dismissed',
  dealt_with: 'dealt_with',
  remove_message: 'message_removed',
} as const

/**
 * Settle one report of `ctx`'s workspace, once: whoever is second gets 409. Who may is the caller's to
 * have asked (here, and `./admin`). `settledBy` null: whoever runs this copy of Echo.
 */
export async function settle(
  ctx: RequestCtx,
  id: string,
  { action }: SettleReport,
  settledBy: string | null
): Promise<ReportRow> {
  const mine = and(eq(reports.tenantId, ctx.tenantId), eq(reports.id, id), notAbout(ctx.userId))
  const done = await transaction(ctx.db, async tx => {
    const [row] = await tx
      .update(reports)
      .set({ outcome: OUTCOMES[action], settledAt: new Date(), settledByUserId: settledBy })
      .where(and(mine, isNull(reports.settledAt)))
      .returning()
    if (!row) {
      const [there] = await tx.select({ id: reports.id }).from(reports).where(mine)
      if (!there) ctx.notFound('Report not found')
      ctx.conflict('Someone has already settled this report', 'already_settled')
    }
    if (action === 'remove_message' && row.kind === 'person')
      throw new BadRequestError('There is no message to remove', 'no_message')
    const erased =
      action === 'remove_message' && row.channelId && row.messageId
        ? await eraseReportedMessage(tx, ctx, row.channelId, row.messageId)
        : null
    return { row, erased, emails: await writeSettledEmails(tx, ctx, row) }
  })

  if (done.erased) await afterErase(ctx, done.erased)
  sendReportEmails(ctx, done.emails)
  ctx.defer(() => nudgeModerators(ctx, done.row.aboutUserId))
  return done.row
}

export async function settleReport(ctx: RequestCtx, input: SettleReport): Promise<Report> {
  await requireModerator(ctx)
  const row = await settle(ctx, ctx.uuid('id'), input, ctx.userId)
  const [report] = await toReports(ctx.db, [row])
  if (!report) ctx.notFound('Report not found')
  return report
}
