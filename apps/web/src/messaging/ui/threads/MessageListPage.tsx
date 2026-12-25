import { EmptyState, PaginationControls, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import type { ComponentProps, ReactNode } from 'react'
import { ColumnHeader } from '../channels/ColumnHeader'

/** The frame of the Mentions and Threads pages: loading, failed, empty, the rows and their pages. */
export function MessageListPage({
  title,
  query,
  empty,
  onPage,
  children,
}: {
  title: string
  query: {
    isPending: boolean
    error: Error | null
    data?: { items: unknown[]; pagination: ComponentProps<typeof PaginationControls>['pagination'] }
    refetch: () => unknown
  }
  empty: { message: string; description: string }
  onPage: (page: number) => void
  children: ReactNode
}) {
  const { data } = query
  return (
    <div className="flex h-full min-h-0 flex-col bg-[color:var(--surface-panel)]">
      <ColumnHeader>
        <h1 className="text-base font-semibold">{title}</h1>
      </ColumnHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="max-w-3xl space-y-3 p-4">
          {query.isPending ? (
            <SkeletonRows rows={5} />
          ) : !data ? (
            <div role="alert" className="space-y-2 text-sm">
              <p>{query.error?.message}</p>
              <button type="button" className="btn btn-sm" onClick={() => query.refetch()}>
                Try again
              </button>
            </div>
          ) : data.items.length === 0 ? (
            <EmptyState {...empty} />
          ) : (
            <>
              <ul aria-label={title} className="divide-y divide-[color:var(--border-subtle)]">
                {children}
              </ul>
              <PaginationControls pagination={data.pagination} onPageChange={onPage} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}
