/** Sending a report, and reading and settling them: a workspace's own, or every workspace's (`admin`). */
import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import {
  adminReportPageSchema,
  adminReportSchema,
  type CreateReport,
  createReportSchema,
  type ReportsQuery,
  reportPageSchema,
  reportReceiptSchema,
  reportSchema,
  type SettleReport,
} from '@rocketflare/shared/reports/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { reportKeys } from '../query-keys'

export type ReportScope = 'workspace' | 'admin'

const BASE = { workspace: '/api/messaging/reports', admin: '/api/admin/reports' } as const
const PAGE = { workspace: reportPageSchema, admin: adminReportPageSchema } as const
const ONE = { workspace: reportSchema, admin: adminReportSchema } as const

export const useSendReport = () =>
  useMutation({
    mutationFn: (report: CreateReport) =>
      api.post('/api/messaging/reports', createReportSchema.parse(report), {
        schema: reportReceiptSchema,
      }),
  })

export const useReports = (scope: ReportScope, status: ReportsQuery['status'], page: number) =>
  useQuery({
    queryKey: reportKeys.list(scope, status, page),
    queryFn: () =>
      api.get(`${BASE[scope]}?status=${status}&page=${page}&pageSize=20`, { schema: PAGE[scope] }),
    meta: { refetchOnSocketOpen: true },
  })

export function useSettleReport(scope: ReportScope) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, action }: SettleReport & { id: string }) =>
      api.post(
        `${BASE[scope]}/${id}/settle`,
        { action },
        { schema: ONE[scope], showErrorToast: false }
      ),
    // Also after a 409: someone else was first, so the list is behind.
    onSettled: () => client.invalidateQueries({ queryKey: reportKeys.all }),
  })
}

export const alreadySettled = (error: unknown) => error instanceof ApiError && error.status === 409
