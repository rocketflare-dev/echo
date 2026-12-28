import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { PersonAvatar } from '../people/PersonAvatar'
import { Dot, untilWords } from './Presence'
import { StatusModal } from './StatusModal'
import { useOwnPresence } from './usePresence'

/** The foot of the navigation panel: the reader as the others see them, and the way to change it. */
export function Me() {
  const { user } = useAuth()
  const mine = useOwnPresence()
  const [open, setOpen] = useState(false)
  if (!user || !mine) return null
  const { status, hidden } = mine
  const name = user.name ?? user.email

  return (
    <div className="shrink-0 border-[color:var(--border-subtle)] border-t p-2">
      <button
        type="button"
        className="channel-row flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-sm pointer-coarse:min-h-11"
        title={status?.until ? untilWords(status.until) : undefined}
        onClick={() => setOpen(true)}
      >
        <PersonAvatar person={{ id: user.id, name, avatarUrl: user.avatarUrl }} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-medium">{name}</span>
            <Dot active={!hidden} />
          </span>
          <span className="block truncate text-muted text-xs">
            {status
              ? `${status.emoji} ${status.text}`
              : hidden
                ? 'Appearing offline'
                : 'Set a status'}
          </span>
        </span>
      </button>
      {/* In the page, not in here: it would take the panel's dark colours. */}
      {open &&
        createPortal(<StatusModal mine={mine} onClose={() => setOpen(false)} />, document.body)}
    </div>
  )
}
