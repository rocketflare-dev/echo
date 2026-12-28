/** In place of the message box, in a direct message that cannot be written in. */
import { DIRECT_MESSAGE_CLOSED_WORDS } from '@rocketflare/shared/blocking/index'
import type { Person } from '@rocketflare/shared/channels/index'
import { personName } from '../channels/names'
import { useSetBlocked } from './useBlocks'

const LINE =
  'flex shrink-0 flex-wrap items-center gap-2 border-t border-[color:var(--border-subtle)] px-4 py-3 text-muted text-sm'

/** `blocked`: the person the reader blocked. Without one, it does not say who blocked. */
export function ClosedBox({ blocked }: { blocked?: Person }) {
  const set = useSetBlocked()
  if (!blocked) return <p className={LINE}>{DIRECT_MESSAGE_CLOSED_WORDS}</p>
  return (
    <div className={LINE}>
      <span>You blocked {personName(blocked)}</span>
      <button
        type="button"
        className="btn btn-outline btn-xs pointer-coarse:min-h-11"
        disabled={set.isPending}
        onClick={() => set.mutate({ person: blocked, on: false })}
      >
        Unblock
      </button>
    </div>
  )
}
