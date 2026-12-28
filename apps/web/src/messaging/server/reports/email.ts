/**
 * The emails about a report. Each says that there is one, its reason and where to go: nothing of the
 * message or the note, and no name of who reported.
 */
import {
  type EmailRef,
  emailButton,
  emailShell,
  enqueueEmail,
  escapeHtml,
  writeEmail,
} from '@rocketflare/kit-sdk/email'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenants, tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  REPORT_REASON_LABELS,
  type ReportReason,
  reportsConfigShape,
} from '@rocketflare/shared/reports/index'
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../store'

interface About {
  reason: ReportReason
  reporterUserId: string | null
  aboutUserId: string | null
}

/** The workspace's owners and admins who may see a report about this person. */
export async function moderatorsOf(db: Db, tenantId: string, aboutUserId: string | null) {
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .where(and(eq(tenantUsers.tenantId, tenantId), inArray(tenantUsers.role, ['owner', 'admin'])))
  return rows.filter(row => row.id !== aboutUserId)
}

async function write(
  tx: Db,
  ctx: RequestCtx,
  to: string,
  subject: string,
  line: string,
  button: { url: string; label: string },
  reason: string
): Promise<EmailRef> {
  return writeEmail(
    { ...ctx, db: tx },
    {
      to,
      subject,
      html: emailShell(
        ctx.config,
        subject,
        `<p>${escapeHtml(line)}</p>\n${emailButton(button.url, button.label)}`
      ),
      text: `${line}\n\n${button.url}`,
      reason,
      tenantId: ctx.tenantId,
    }
  )
}

async function workspaceName(tx: Db, ctx: RequestCtx): Promise<string> {
  const [tenant] = await tx
    .select({ name: tenants.name })
    .from(tenants)
    .where(eq(tenants.id, ctx.tenantId))
  return tenant?.name ?? ctx.config.APP_NAME
}

/** A new report: the other owners and admins, and whoever runs this copy of Echo. */
export async function writeReportedEmails(
  tx: Db,
  ctx: RequestCtx,
  { reason, reporterUserId, aboutUserId }: About
): Promise<EmailRef[]> {
  const name = await workspaceName(tx, ctx)
  const subject = `New report in ${name}`
  const line = `Something was reported in ${name}. Reason: ${REPORT_REASON_LABELS[reason]}.`
  const send = (to: string, path: string) =>
    write(
      tx,
      ctx,
      to,
      subject,
      line,
      { url: `${ctx.config.APP_URL}${path}`, label: 'See the report' },
      'messaging.report-new'
    )

  const refs: EmailRef[] = []
  const moderators = await moderatorsOf(tx, ctx.tenantId, aboutUserId)
  for (const { id, email } of moderators)
    if (id !== reporterUserId) refs.push(await send(email, '/settings?tab=reports'))

  const operator = z.object(reportsConfigShape).parse(ctx.config).REPORTS_EMAIL
  if (operator) {
    // Whoever it is about is never told, the person who runs Echo included.
    const [about] = aboutUserId
      ? await tx.select({ email: users.email }).from(users).where(eq(users.id, aboutUserId))
      : []
    if (about?.email.toLowerCase() !== operator.toLowerCase())
      refs.push(await send(operator, '/admin/reports'))
  }
  return refs
}

/** To the person who reported, once it is settled. */
export async function writeSettledEmails(
  tx: Db,
  ctx: RequestCtx,
  { reason, reporterUserId }: About
): Promise<EmailRef[]> {
  if (!reporterUserId) return []
  const [reporter] = await tx
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, reporterUserId))
  if (!reporter) return []
  const name = await workspaceName(tx, ctx)
  return [
    await write(
      tx,
      ctx,
      reporter.email,
      `Your report in ${name} has been settled`,
      `The report you made in ${name} has been looked at and settled. Reason: ${REPORT_REASON_LABELS[reason]}.`,
      { url: ctx.config.APP_URL, label: `Open ${ctx.config.APP_NAME}` },
      'messaging.report-settled'
    ),
  ]
}

/** After the commit. */
export function sendReportEmails(ctx: RequestCtx, refs: EmailRef[]): void {
  if (refs.length) ctx.defer(() => Promise.all(refs.map(ref => enqueueEmail(ctx, ref))))
}
