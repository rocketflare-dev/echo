/** `/api/messaging/reports`: the paths in `@rocketflare/shared/reports/index`. */
import { createRouter, rateLimit, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  createReportSchema,
  type ReportsQuery,
  reportsQuerySchema,
  type SettleReport,
  settleReportSchema,
} from '@rocketflare/shared/reports/index'
import type { z } from 'zod'
import { createReport, listReports, settleReport } from './service'

export const reportsRouter = createRouter()

reportsRouter.post(
  '/reports',
  rateLimit({ name: 'report', limit: 10, window: 60 }),
  validate('json', createReportSchema),
  async c => {
    const ctx = requestCtx(c)
    const { id, created } = await createReport(
      ctx,
      ctx.valid<z.output<typeof createReportSchema>>('json')
    )
    return c.json({ id }, created ? 201 : 200)
  }
)

reportsRouter.get('/reports', validate('query', reportsQuerySchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await listReports(ctx, ctx.valid<ReportsQuery>('query')))
})

reportsRouter.post('/reports/:id/settle', validate('json', settleReportSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await settleReport(ctx, ctx.valid<SettleReport>('json')))
})
