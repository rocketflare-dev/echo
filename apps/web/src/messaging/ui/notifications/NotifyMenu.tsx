/** The bell in a conversation's header: what in it notifies the reader. */
import { BellIcon, BellSlashIcon, CheckIcon } from '@heroicons/react/24/outline'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { NotifyLevel } from '@rocketflare/shared/notifications/index'
import { useEffect, useRef, useState } from 'react'
import { useSetNotify } from './useNotifications'

interface Choice {
  level: NotifyLevel
  label: string
}

const CHANNEL_CHOICES: Choice[] = [
  { level: 'all', label: 'All messages' },
  { level: 'mentions', label: 'Mentions only' },
  { level: 'muted', label: 'Muted' },
]
/** In a direct message every message notifies, so `all` and `mentions` are one choice. */
const DIRECT_CHOICES: Choice[] = [
  { level: 'mentions', label: 'On' },
  { level: 'muted', label: 'Muted' },
]

/** Closes on Esc, and on a click or the focus going elsewhere. */
function useMenu() {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Esc also closes a thread: one thing at a time.
      event.stopPropagation()
      event.preventDefault()
      setOpen(false)
      box.current?.querySelector('button')?.focus()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('focusin', away)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('focusin', away)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])
  return { open, setOpen, box }
}

export function NotifyMenu({ channel }: { channel: Channel }) {
  const { open, setOpen, box } = useMenu()
  const set = useSetNotify(channel)
  const direct = channel.kind === 'dm'
  const choices = direct ? DIRECT_CHOICES : CHANNEL_CHOICES
  const current = direct && channel.notify === 'all' ? 'mentions' : channel.notify
  const label = choices.find(c => c.level === current)?.label ?? ''
  const Bell = channel.notify === 'muted' ? BellSlashIcon : BellIcon

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        className="btn btn-ghost btn-sm btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        aria-label={`Notifications: ${label}`}
        title={`Notifications: ${label}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Bell aria-hidden="true" className="h-4 w-4" />
      </button>
      {open && (
        <fieldset className="popover-surface absolute right-0 top-full z-50 mt-1 w-52 p-1.5">
          <legend className="sr-only">Notify me about</legend>
          {choices.map(choice => (
            <button
              key={choice.level}
              type="button"
              aria-pressed={choice.level === current}
              className="nav-item flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm pointer-coarse:min-h-11"
              onClick={() => {
                setOpen(false)
                box.current?.querySelector('button')?.focus()
                if (choice.level !== current) set.mutate(choice.level)
              }}
            >
              <span className="flex-1">{choice.label}</span>
              {choice.level === current && (
                <CheckIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
              )}
            </button>
          ))}
        </fieldset>
      )}
    </div>
  )
}
