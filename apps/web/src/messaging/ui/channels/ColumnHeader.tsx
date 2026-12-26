import type { ReactNode } from 'react'

/** The head of the conversation column. A container, so its buttons answer to its own width. */
export function ColumnHeader({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <header className="column-head @container flex shrink-0 flex-wrap items-center gap-2 px-3 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </header>
  )
}
