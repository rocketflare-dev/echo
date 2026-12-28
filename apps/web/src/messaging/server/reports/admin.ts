/**
 * Reports over every workspace, for whoever runs this copy of Echo (platform admins), served by the
 * app's `/api/admin/reports`. It reads the reports' own copies and opens no conversation. Each function
 * asks for a platform admin itself.
 */
import { asDatabaseOwner, tenantDatabase } from '@rocketflare/kit-sdk/db'
import { ConflictError, ForbiddenError, NotFoundError } from '@rocketflare/kit-sdk/errors'
import { nudgeEntity } from '@rocketflare/kit-sdk/events'
import { pageWindow, type RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenants } from '@rocketflare/kit-sdk/schema-symbols'
import type { PluginContext } from '@rocketflare/kit-sdk/types'
import type { AdminReport, ReportsQuery, SettleReport } from '@rocketflare/shared/reports/index'
import { and, count, eq, inArray } from 'drizzle-orm'
import { messagingReports } from '../../db/schema'
import type { Db } from '../store'
import { newestFirst, notAbout, type ReportRow, settle, toReports, withStatus } from './service'

const reports = messagingReports

/** What the admin routes have: a person and the app's services, and no workspace of the request's. */
export type OperatorCtx = PluginContext &
  Pick<RequestCtx, 'userId' | 'isGlobalAdmin' | 'realtime' | 'defer' | 'enqueue' | 'storage'>

function requireOperator(ctx: OperatorCtx): void {
  if (!ctx.isGlobalAdmin) throw new ForbiddenError('Global admin access required')
}

/**
 * The report's workspace, for the code a member's request runs. Only what settling and removing a message
 * use is here.
 */
function inWorkspace(ctx: OperatorCtx, tenantId: string, db: Db): RequestCtx {
  const notFound = (message: string): never => {
    throw new NotFoundError(message)
  }
  return {
    ...ctx,
    tenantId,
    db,
    notFound,
    conflict: (message: string, code?: string): never => {
      throw new ConflictError(message, code)
    },
    nudge: (entity: string, id?: string) => nudgeEntity(ctx.realtime, tenantId, entity, id),
  } as unknown as RequestCtx
}

async function withWorkspaces(db: Db, rows: ReportRow[]): Promise<AdminReport[]> {
  if (!rows.length) return []
  const [found, named] = await Promise.all([
    toReports(db, rows),
    db
      .select({ id: tenants.id, name: tenants.name })
      .from(tenants)
      .where(inArray(tenants.id, [...new Set(rows.map(row => row.tenantId))])),
  ])
  const byId = new Map(named.map(tenant => [tenant.id, tenant]))
  return found.flatMap((report, i) => {
    const workspace = byId.get(rows[i]?.tenantId ?? '')
    return workspace ? [{ ...report, workspace }] : []
  })
}

export async function listAllReports(
  ctx: OperatorCtx,
  query: ReportsQuery
): Promise<{ items: AdminReport[]; total: number }> {
  requireOperator(ctx)
  const where = and(withStatus(query.status), notAbout(ctx.userId))
  const { limit, offset } = pageWindow(query)
  return asDatabaseOwner(ctx.db, async owner => {
    const rows = await owner
      .select()
      .from(reports)
      .where(where)
      .orderBy(...newestFirst(query.status))
      .limit(limit)
      .offset(offset)
    const [all] = await owner.select({ total: count() }).from(reports).where(where)
    return { items: await withWorkspaces(owner, rows), total: all?.total ?? 0 }
  })
}

export async function settleAnyReport(
  ctx: OperatorCtx,
  id: string,
  input: SettleReport
): Promise<AdminReport> {
  requireOperator(ctx)
  const found = await asDatabaseOwner(ctx.db, async owner => {
    const [row] = await owner
      .select({ tenantId: reports.tenantId })
      .from(reports)
      .where(and(eq(reports.id, id), notAbout(ctx.userId)))
    return row && { tenantId: row.tenantId, owner }
  })
  if (!found) throw new NotFoundError('Report not found')
  const db = tenantDatabase(found.owner, found.tenantId)
  const row = await settle(inWorkspace(ctx, found.tenantId, db), id, input, null)
  const [report] = await withWorkspaces(db, [row])
  if (!report) throw new NotFoundError('Report not found')
  return report
}
