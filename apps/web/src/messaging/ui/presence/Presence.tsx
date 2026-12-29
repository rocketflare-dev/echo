import { formatDateTime } from '@rocketflare/kit-sdk/ui-kit'
import type { Status } from '@rocketflare/shared/presence/index'
import { useKnownBlockedIds } from '../blocking/useBlocks'
import { usePersonPresence } from './usePresence'

/** Filled when active, a ring when away, and named: never colour alone. */
export function Dot({ active, named = true }: { active: boolean; named?: boolean }) {
  const label = active ? 'Active' : 'Away'
  return (
    <span
      {...(named ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })}
      data-active={active ? '' : undefined}
      className={`presence-dot inline-block h-2.5 w-2.5 shrink-0 rounded-full border-2 ${
        active ? 'border-success bg-success' : 'border-current text-muted'
      }`}
    />
  )
}

/**
 * Nothing until it is known: a person is not shown away and then active. `activeOnly` where the
 * reader may know nothing of the person, so silence does not mean away.
 */
export function PersonDot({ userId, activeOnly }: { userId: string; activeOnly?: boolean }) {
  const { known, active } = usePersonPresence(userId)
  return known && (active || !activeOnly) ? <Dot active={active} /> : null
}

/** "until 14:00", with the day when it is another. */
export function untilWords(until: Date, now = new Date()): string {
  const today = until.toDateString() === now.toDateString()
  return `until ${
    today
      ? until.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
      : formatDateTime(until)
  }`
}

/** A status is its person's own words, so someone the reader blocked has none here. */
function useStatus(userId: string | null | undefined): Status | null {
  const { status } = usePersonPresence(userId)
  const blocked = useKnownBlockedIds()
  return !status || !userId || !blocked || blocked.has(userId) ? null : status
}

/** Beside a name: the emoji, and the rest under the pointer. */
export function StatusEmoji({
  userId,
  className = '',
}: {
  userId: string | null | undefined
  className?: string
}) {
  const status = useStatus(userId)
  if (!status) return null
  const words = [status.text, status.until && untilWords(status.until)].filter(Boolean).join(', ')
  return (
    <span
      role="img"
      aria-label={`Status: ${words || status.emoji}`}
      title={words || undefined}
      className={`shrink-0 font-normal text-sm ${className}`}
    >
      {status.emoji}
    </span>
  )
}

/** Active or away, and the whole status, in words. */
export function PresenceLine({ userId, className = '' }: { userId: string; className?: string }) {
  const { known, active } = usePersonPresence(userId)
  const status = useStatus(userId)
  if (!known) return null
  return (
    <p className={`flex min-w-0 flex-wrap items-center gap-x-2 ${className}`}>
      <span className="flex shrink-0 items-center gap-1.5">
        <Dot active={active} named={false} />
        {active ? 'Active' : 'Away'}
      </span>
      {status && (
        <span className="min-w-0 break-words">
          {status.emoji} {status.text}
          {status.until && <span className="text-muted"> {untilWords(status.until)}</span>}
        </span>
      )}
    </p>
  )
}
