/** The Agents page's Background work tab, for owners and admins: which chats wait to be read, and what ran by itself. */

import { ClockIcon } from '@heroicons/react/24/outline'
import {
  EmptyState,
  PaginationControls,
  SectionPanel,
  SectionPanelSkeleton,
} from '@rocketflare/kit-sdk/ui-kit'
import { useState } from 'react'
import { JobRow } from './JobRow'
import { useBackgroundWork } from './resource'
import { PANEL_TABLE } from './table'
import { WaitingChats } from './WaitingChats'

export default function BackgroundWork() {
  const [page, setPage] = useState(1)
  const { data, error, isFetching } = useBackgroundWork(page)
  if (error && !data)
    return (
      <p role="alert" className="text-error text-sm">
        {error.message}
      </p>
    )
  if (!data) return <SectionPanelSkeleton rows={6} />
  return (
    <div className="space-y-4">
      <WaitingChats waiting={data.waiting} />
      <SectionPanel
        flush
        title="What ran"
        description="The last two weeks. These are fixed jobs, not agents: open one to see its steps. A suggested decision is shown under its message until someone in the channel records or dismisses it."
      >
        {data.items.length === 0 ? (
          <EmptyState icon={ClockIcon} size="sm" message="Nothing has run yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className={PANEL_TABLE} aria-label="What ran">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>About</th>
                  <th>Result</th>
                  <th>Started</th>
                  <th className="text-right">Took</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map(one => (
                  <JobRow key={one.id} job={one} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <PaginationControls
          pagination={data.pagination}
          onPageChange={setPage}
          isLoading={isFetching}
          className="p-4"
        />
      </SectionPanel>
    </div>
  )
}
