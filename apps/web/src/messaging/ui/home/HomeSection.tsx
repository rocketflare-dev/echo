/** One list of Home under its heading, drawn only when it has something in it. */
import type { ReactNode } from 'react'

export function HomeSection({
  id,
  title,
  count,
  note,
  children,
}: {
  id: string
  title: string
  /** Left out at nothing. */
  count: number | string
  note?: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby={`home-${id}`}>
      <div className="flex items-baseline gap-2 border-[color:var(--border-default)] border-b pb-1.5">
        <h2 id={`home-${id}`} className="text-base font-semibold">
          {title}
        </h2>
        {count !== 0 && <span className="text-muted text-sm tabular-nums">{count}</span>}
      </div>
      {note && <p className="pt-2 text-muted text-xs">{note}</p>}
      <ul className="divide-y divide-[color:var(--border-subtle)]">{children}</ul>
    </section>
  )
}
