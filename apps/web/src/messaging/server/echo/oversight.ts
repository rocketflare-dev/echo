/**
 * Owners reading what people ask in Ask Echo, while they have turned it on (`docs/app/at-echo.md`).
 *
 * It is a record kept beside the conversation, and no way into it: `../access.ts` has no exception.
 * Each record hangs from the setting's own row, so turning it off deletes them all.
 */

import type { PaginationQuery } from '@rocketflare/kit-contracts/pagination'
import { affected, transaction } from '@rocketflare/kit-sdk/db'
import {
  type EmailRef,
  emailButton,
  emailShell,
  enqueueEmail,
  escapeHtml,
  writeEmail,
} from '@rocketflare/kit-sdk/email'
import { pageWindow, type RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenants, tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import type { Person } from '@rocketflare/shared/channels/index'
import {
  ECHO_OVERSIGHT_SUBJECT,
  type EchoOversight,
  type EchoRecordKind,
  type EchoRecordPeople,
  type EchoRecordThread,
  type SetEchoOversight,
} from '@rocketflare/shared/echo-oversight/index'
import { MESSAGING_CHANNELS_ENTITY } from '@rocketflare/shared/messaging/index'
import { and, asc, desc, eq, inArray, max, min, ne, sql } from 'drizzle-orm'
import { messagingEchoOversight, messagingEchoRecords } from '../../db/schema'
import { belongsToWorkspace } from '../access'
import { namesOf } from '../extras'
import { mentionsIn } from '../mentions/parse'
import { type Db, workspaceRole } from '../store'

const oversight = messagingEchoOversight
const records = messagingEchoRecords

/** Whether the conversation tells the person in it that owners can read it. */
export async function saysOwnersRead(db: Db, tenantId: string): Promise<boolean> {
  const [row] = await db
    .select({ notice: oversight.notice })
    .from(oversight)
    .where(eq(oversight.tenantId, tenantId))
  return row?.notice ?? false
}

interface Said {
  userId: string
  threadId: string
  messageId: string
  body: string
}

/**
 * Keep what was just written, in the transaction that writes it. `edit` and `answer`: only of a question
 * that is itself on record, so nothing of one asked before it was turned on is ever kept.
 */
export async function keepRecord(
  tx: Db,
  tenantId: string,
  kind: EchoRecordKind,
  { questionId, ...said }: Said & { questionId: string }
): Promise<void> {
  // Locked, so turning it off waits for this to commit and then deletes it too.
  const [on] = await tx
    .select({ tenantId: oversight.tenantId })
    .from(oversight)
    .where(eq(oversight.tenantId, tenantId))
    .for('key share')
  if (!on) return
  if (kind !== 'question') {
    const [asked] = await tx
      .select({ id: records.id })
      .from(records)
      .where(
        and(
          eq(records.tenantId, tenantId),
          eq(records.userId, said.userId),
          eq(records.messageId, questionId),
          eq(records.kind, 'question')
        )
      )
    if (!asked) return
  }
  await tx.insert(records).values({ tenantId, kind, ...said })
}

/**
 * The role the database holds, and not only the caller's rights: a platform admin has every right, and is
 * no owner here.
 */
async function requireOwner(ctx: RequestCtx): Promise<void> {
  ctx.guard('manage', ECHO_OVERSIGHT_SUBJECT)
  if ((await workspaceRole(ctx.db, ctx)) !== 'owner')
    ctx.forbidden('Only this workspace’s owners can read or change this', 'owners_only')
}

async function current(ctx: RequestCtx): Promise<EchoOversight> {
  const [row] = await ctx.db
    .select({
      since: oversight.createdAt,
      notice: oversight.notice,
      name: users.name,
      email: users.email,
    })
    .from(oversight)
    .leftJoin(users, eq(users.id, oversight.turnedOnByUserId))
    .where(eq(oversight.tenantId, ctx.tenantId))
  return row
    ? { on: true, since: row.since, by: row.name ?? row.email, notice: row.notice }
    : { on: false, since: null, by: null, notice: true }
}

export async function getOversight(ctx: RequestCtx): Promise<EchoOversight> {
  await requireOwner(ctx)
  return current(ctx)
}

/** One email to every other member, written with the change: it is never on without them being told. */
async function tellMembers(tx: Db, ctx: RequestCtx): Promise<EmailRef[]> {
  const [tenant] = await tx
    .select({ name: tenants.name })
    .from(tenants)
    .where(eq(tenants.id, ctx.tenantId))
  const members = await tx
    .select({ email: users.email })
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        ne(tenantUsers.userId, ctx.userId),
        belongsToWorkspace
      )
    )
  const where = tenant?.name ?? ctx.config.APP_NAME
  const subject = `Owners of ${where} can now read what you ask Echo`
  const says = [
    `From now on, the owners of ${where} can read what you ask in Ask Echo, and Echo’s answers.`,
    'This includes questions you later edit, delete or clear. They cannot see anything you asked before now, and they still cannot read your direct messages with other people or private channels they are not in.',
  ]
  const url = `${ctx.config.APP_URL}/ask-echo`
  const html = emailShell(
    ctx.config,
    subject,
    `${says.map(line => `<p>${escapeHtml(line)}</p>`).join('\n')}\n${emailButton(url, 'Open Ask Echo')}`
  )
  const refs: EmailRef[] = []
  for (const { email } of members)
    refs.push(
      await writeEmail(
        { ...ctx, db: tx },
        {
          to: email,
          subject,
          html,
          text: `${says.join('\n\n')}\n\n${url}`,
          reason: 'messaging.echo-oversight-on',
          tenantId: ctx.tenantId,
        }
      )
    )
  return refs
}

export async function setOversight(
  ctx: RequestCtx,
  { on, notice }: SetEchoOversight
): Promise<EchoOversight> {
  await requireOwner(ctx)
  if (on) {
    const emails = await transaction(ctx.db, async tx => {
      const [row] = await tx
        .insert(oversight)
        .values({ tenantId: ctx.tenantId, turnedOnByUserId: ctx.userId, notice })
        .onConflictDoNothing()
        .returning({ tenantId: oversight.tenantId })
      return row ? tellMembers(tx, ctx) : null
    })
    if (emails) {
      ctx.defer(() => Promise.all(emails.map(ref => enqueueEmail(ctx, ref))))
      ctx.nudge(MESSAGING_CHANNELS_ENTITY)
    } else if (notice !== undefined) {
      await ctx.db.update(oversight).set({ notice }).where(eq(oversight.tenantId, ctx.tenantId))
      ctx.nudge(MESSAGING_CHANNELS_ENTITY)
    }
  } else {
    // The records go with it.
    const off = await ctx.db.delete(oversight).where(eq(oversight.tenantId, ctx.tenantId))
    if (affected(off)) ctx.nudge(MESSAGING_CHANNELS_ENTITY)
  }
  return current(ctx)
}

const PERSON = { id: users.id, name: users.name, email: users.email, avatarUrl: users.avatarUrl }

export async function listRecordPeople(ctx: RequestCtx): Promise<EchoRecordPeople> {
  await requireOwner(ctx)
  const lastAt = max(records.createdAt)
  const rows = await ctx.db
    .select({
      person: PERSON,
      questions: sql<number>`count(*) filter (where ${records.kind} = 'question')::int`,
      lastAt,
    })
    .from(records)
    .innerJoin(users, eq(users.id, records.userId))
    .where(eq(records.tenantId, ctx.tenantId))
    .groupBy(users.id)
    .orderBy(desc(lastAt))
  return { items: rows.map(row => ({ ...row, lastAt: row.lastAt as Date })) }
}

/** Nobody, and somebody of another workspace, are both an empty page of nobody. */
export async function listRecordThreads(
  ctx: RequestCtx,
  userId: string,
  query: PaginationQuery
): Promise<{ person: Person | null; items: EchoRecordThread[]; total: number }> {
  await requireOwner(ctx)
  const theirs = and(eq(records.tenantId, ctx.tenantId), eq(records.userId, userId))
  const { limit, offset } = pageWindow(query)
  const [threads, [all], [person]] = await Promise.all([
    ctx.db
      .select({ id: records.threadId })
      .from(records)
      .where(theirs)
      .groupBy(records.threadId)
      .orderBy(desc(min(records.createdAt)), asc(records.threadId))
      .limit(limit)
      .offset(offset),
    ctx.db
      .select({ total: sql<number>`count(distinct ${records.threadId})::int` })
      .from(records)
      .where(theirs),
    ctx.db
      .select(PERSON)
      .from(tenantUsers)
      .innerJoin(users, eq(users.id, tenantUsers.userId))
      .where(
        and(
          eq(tenantUsers.tenantId, ctx.tenantId),
          eq(tenantUsers.userId, userId),
          belongsToWorkspace
        )
      ),
  ])
  const who = { person: person ?? null, total: all?.total ?? 0 }
  if (!threads.length) return { ...who, items: [] }
  const rows = await ctx.db
    .select()
    .from(records)
    .where(
      and(
        theirs,
        inArray(
          records.threadId,
          threads.map(one => one.id)
        )
      )
    )
    .orderBy(asc(records.createdAt), asc(records.id))
  const named = (body: string) => mentionsIn(body).people
  const names = await namesOf(ctx.db, ctx, [...new Set(rows.flatMap(row => named(row.body)))])
  return {
    ...who,
    items: threads.map(({ id }) => ({
      id,
      entries: rows
        .filter(row => row.threadId === id)
        .map(({ id, messageId, kind, body, createdAt }) => ({
          id,
          messageId,
          kind,
          body,
          mentions: named(body).flatMap(one => names.get(one) ?? []),
          at: createdAt,
        })),
    })),
  }
}
