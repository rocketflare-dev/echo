/** The reports, open or settled: Settings → Reports, and Admin → Reports over every workspace. */
import { FlagIcon } from '@heroicons/react/24/outline'
import {
  ConfirmModal,
  EmptyState,
  PaginationControls,
  SectionPanel,
  SkeletonRows,
} from '@rocketflare/kit-sdk/ui-kit'
import type {
  AdminReport,
  Report,
  ReportsQuery,
  SettleReport,
} from '@rocketflare/shared/reports/index'
import { useState } from 'react'
import { ReportRow } from './ReportRow'
import { alreadySettled, type ReportScope, useReports, useSettleReport } from './useReports'

const STATUSES: { value: ReportsQuery['status']; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'settled', label: 'Settled' },
]

export function ReportList({ scope }: { scope: ReportScope }) {
  const [status, setStatus] = useState<ReportsQuery['status']>('open')
  const [page, setPage] = useState(1)
  const [removing, setRemoving] = useState<string | null>(null)
  const { data, error, isFetching } = useReports(scope, status, page)
  const settle = useSettleReport(scope)
  // The last one on a later page was settled: back to the page before.
  const last = data?.pagination.totalPages ?? 0
  if (page > 1 && last > 0 && page > last) setPage(last)

  // Only the list over every workspace names one.
  const items: (Report & { workspace?: AdminReport['workspace'] })[] = data?.items ?? []

  const act = (id: string, action: SettleReport['action']) => {
    if (action === 'remove_message') setRemoving(id)
    else settle.mutate({ id, action })
  }

  return (
    <SectionPanel
      title="Reports"
      actions={
        <div role="tablist" className="tabs tabs-box tabs-sm">
          {STATUSES.map(one => (
            <button
              key={one.value}
              type="button"
              role="tab"
              aria-selected={status === one.value}
              className={`tab pointer-coarse:min-h-11 ${status === one.value ? 'tab-active' : ''}`}
              onClick={() => {
                setStatus(one.value)
                setPage(1)
                settle.reset()
              }}
            >
              {one.label}
            </button>
          ))}
        </div>
      }
    >
      {settle.error &&
        (alreadySettled(settle.error) ? (
          <p role="alert" className="alert alert-info text-sm">
            Someone else had already settled that report.
          </p>
        ) : (
          <p role="alert" className="alert alert-error text-sm">
            {settle.error.message}
          </p>
        ))}
      {error ? (
        <p role="alert" className="text-sm">
          {error.message}
        </p>
      ) : !data ? (
        <SkeletonRows rows={3} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={FlagIcon}
          message={status === 'open' ? 'Nothing to look at' : 'Nothing settled yet'}
          description={
            status === 'open'
              ? 'When somebody reports a message or a person, it shows here.'
              : 'Reports move here once someone has dealt with them.'
          }
        />
      ) : (
        <ul aria-label="Reports" className="divide-y divide-[color:var(--border-subtle)]">
          {items.map(report => (
            <ReportRow
              key={report.id}
              report={report}
              workspace={report.workspace?.name}
              busy={settle.isPending}
              onSettle={action => act(report.id, action)}
            />
          ))}
        </ul>
      )}
      {data && (
        <PaginationControls
          pagination={data.pagination}
          onPageChange={setPage}
          isLoading={isFetching}
        />
      )}
      <ConfirmModal
        isOpen={removing !== null}
        title="Remove this message?"
        message="It is deleted for everyone in the conversation, and cannot be brought back."
        confirmText="Remove message"
        confirmButtonClass="btn-error"
        isLoading={settle.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing)
            settle.mutate(
              { id: removing, action: 'remove_message' },
              { onSettled: () => setRemoving(null) }
            )
        }}
      />
    </SectionPanel>
  )
}
