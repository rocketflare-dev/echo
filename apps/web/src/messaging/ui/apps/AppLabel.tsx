/** What is said beside a name: that it is an app's message, or which app a person posted it through. */

/** In words beside an app's name, so it is never taken for a person. */
export function AppLabel() {
  return (
    <span className="rounded border border-[color:var(--border-subtle)] px-1 font-medium text-muted text-xs">
      App
    </span>
  )
}

/** "via Claude", with the name as that app gives it. */
export function ViaLine({ via }: { via: string | undefined }) {
  if (!via) return null
  return (
    <span className="max-w-48 truncate text-muted text-xs" title={`via ${via}`}>
      via {via}
    </span>
  )
}
