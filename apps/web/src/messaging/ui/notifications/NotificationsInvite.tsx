/**
 * The one invitation to turn notifications on, at the foot of the navigation panel: nothing over the
 * messages or the message box moves. It goes once turned on, refused or put off.
 */
import { useState } from 'react'
import { recall, remember } from '../remember'
import { pushSupport, switchedOff } from './push'
import { useThisBrowser } from './useNotifications'

const DISMISSED = 'echo.push.dismissed'

export function NotificationsInvite() {
  const [dismissed, setDismissed] = useState(() => recall(DISMISSED) === 'true')
  const undecided =
    !dismissed &&
    !switchedOff() &&
    pushSupport() === 'ready' &&
    Notification.permission === 'default'
  const { state, on } = useThisBrowser({ enabled: undecided })
  if (!undecided || state !== 'off') return null

  return (
    <section
      aria-label="Turn on notifications"
      className="shrink-0 space-y-2 border-t border-[color:var(--border-subtle)] px-3 py-2 text-sm"
    >
      <p>Get a notification for direct messages and mentions</p>
      <div className="flex gap-1">
        <button
          type="button"
          className="btn btn-primary btn-sm pointer-coarse:min-h-11"
          disabled={on.isPending}
          onClick={() => on.mutate()}
        >
          {on.isPending ? 'Turning on…' : 'Turn on'}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm pointer-coarse:min-h-11"
          onClick={() => {
            remember(DISMISSED, 'true')
            setDismissed(true)
          }}
        >
          Not now
        </button>
      </div>
    </section>
  )
}
