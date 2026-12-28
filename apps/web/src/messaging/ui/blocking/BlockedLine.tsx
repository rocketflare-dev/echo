/** What stands where something written by a person the reader blocked would be. */
import { BLOCKED_MESSAGE_WORDS } from '@rocketflare/shared/blocking/index'

export const BLOCKED_TOGGLE = 'btn btn-ghost btn-xs pointer-coarse:min-h-11'

export function BlockedLine({ onShow }: { onShow: () => void }) {
  return (
    <p className="flex flex-wrap items-center gap-2 pl-9 text-muted text-sm">
      <span>{BLOCKED_MESSAGE_WORDS}</span>
      <button type="button" className={BLOCKED_TOGGLE} onClick={onShow}>
        Show
      </button>
    </p>
  )
}
