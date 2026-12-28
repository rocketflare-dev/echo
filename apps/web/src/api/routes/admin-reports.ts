/**
 * `/api/admin/reports`: what was reported in every workspace of this copy of Echo, mounted inside
 * `adminRouter`, so behind `globalAdminMiddleware`. The app's core names no domain, so the domain that
 * keeps the reports gives its two functions as the extension `admin.reports`; each asks for a platform
 * admin itself.
 */

import { contractsOf } from '@rocketflare/kit-core/http/middleware/contracts'
import { platformOf } from '@rocketflare/kit-core/http/middleware/platform'
import { unitsOf } from '@rocketflare/kit-core/http/middleware/units'
import { paginated } from '@rocketflare/kit-core/http/pagination'
import { uuidParam, withAuth } from '@rocketflare/kit-core/http/route-helpers'
import { createRouter } from '@rocketflare/kit-core/http/router'
import type { AppContext } from '@rocketflare/kit-core/http/types'
import { validate } from '@rocketflare/kit-core/http/validate'
import { NotFoundError } from '@rocketflare/kit-sdk/errors'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { backgroundMethods } from '@rocketflare/kit-sdk/jobs'
import type { PluginContext } from '@rocketflare/kit-sdk/types'
import { extensions } from '@rocketflare/kit-sdk/units'
import {
  type AdminReport,
  type ReportsQuery,
  reportsQuerySchema,
  type SettleReport,
  settleReportSchema,
} from '@rocketflare/shared/reports/index'
import { z } from 'zod'

export const adminReportsRouter = createRouter()

/** A person and the app's services, and no workspace of the request's. */
type Operator = PluginContext &
  Pick<RequestCtx, 'userId' | 'isGlobalAdmin' | 'realtime' | 'defer' | 'enqueue' | 'storage'>

interface ReportsDesk {
  list(ctx: Operator, query: ReportsQuery): Promise<{ items: AdminReport[]; total: number }>
  settle(ctx: Operator, id: string, input: SettleReport): Promise<AdminReport>
}

const aFunction = z.custom<(...args: never[]) => unknown>(value => typeof value === 'function')
const deskSchema = z.object({ list: aFunction, settle: aFunction })

function desk(c: AppContext): ReportsDesk {
  const [found] = extensions({ units: unitsOf(c) }, 'admin.reports')
  if (!found) throw new NotFoundError('Reports are not kept here')
  return deskSchema.parse(found) as unknown as ReportsDesk
}

function operator(c: AppContext): Operator {
  const { db, cfg, logger, auth, defer, realtime } = withAuth(c)
  // Every signed-in request's auth carries one.
  if (!auth.actor) throw new Error('admin reports: a request with no actor')
  const base: PluginContext = {
    db,
    config: cfg,
    logger,
    env: c.env,
    platform: platformOf(c),
    units: unitsOf(c),
    contracts: contractsOf(c),
    actor: auth.actor,
  }
  const { enqueue, storage } = backgroundMethods(base)
  return {
    ...base,
    userId: auth.user.id,
    isGlobalAdmin: auth.isGlobalAdmin,
    defer,
    realtime,
    enqueue,
    storage,
  }
}

adminReportsRouter.get('/reports', validate('query', reportsQuerySchema), async c => {
  const query = c.req.valid('query')
  const { items, total } = await desk(c).list(operator(c), query)
  return c.json(paginated(items, total, query))
})

adminReportsRouter.post('/reports/:id/settle', validate('json', settleReportSchema), async c => {
  const id = uuidParam(c, 'id')
  return c.json(await desk(c).settle(operator(c), id, c.req.valid('json')))
})
