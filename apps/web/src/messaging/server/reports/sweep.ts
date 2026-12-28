/** Every hour, delete the reports settled long enough ago, and with each its copy of a message. */
import { perTenantTask, type TenantCronCtx } from '@rocketflare/kit-sdk/jobs'
import { REPORT_KEPT_DAYS } from '@rocketflare/shared/reports/index'
import { and, eq, lt } from 'drizzle-orm'
import { messagingReports } from '../../db/schema'

export async function sweepReports(ctx: TenantCronCtx): Promise<void> {
  const r = messagingReports
  const before = new Date(Date.now() - REPORT_KEPT_DAYS * 24 * 60 * 60_000)
  await ctx.db.delete(r).where(and(eq(r.tenantId, ctx.tenantId), lt(r.settledAt, before)))
}

export const deleteOldReports = perTenantTask('messaging.delete-old-reports', sweepReports)
