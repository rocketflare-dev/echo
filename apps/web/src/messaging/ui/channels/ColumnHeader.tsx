import { ArrowLeftIcon } from '@heroicons/react/24/outline'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

/** The head of the right-hand column. On a phone, where it is the only column, it has the way back. */
export function ColumnHeader({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-[color:var(--border-subtle)] px-3 py-2">
      <Link
        to="/channels"
        className="btn btn-ghost btn-sm btn-square md:hidden pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        aria-label="Back to channels"
      >
        <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
      </Link>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </header>
  )
}
