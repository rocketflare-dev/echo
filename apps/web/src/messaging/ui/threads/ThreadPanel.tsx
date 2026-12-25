import { ArrowLeftIcon, XMarkIcon } from '@heroicons/react/24/outline'
import type { Channel } from '@rocketflare/shared/channels/index'
import { useEffect } from 'react'
import { ConversationPane } from '../messages/ConversationPane'
import { ThreadResizer } from './ThreadResizer'

const BUTTON = 'btn btn-ghost btn-sm btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11'

/** The third column: one thread. Esc closes it; where both do not fit it is the area, with a way back. */
export function ThreadPanel({
  channel,
  rootId,
  target,
  onClose,
}: {
  channel: Channel
  rootId: string
  target?: number
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A list, an editor or a dialog that took the key first keeps it.
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]'))
        onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Closing puts focus back where the thread was opened from.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    return () => {
      if (opener?.isConnected) requestAnimationFrame(() => opener.focus())
    }
  }, [])

  return (
    <aside aria-label="Thread" className="thread-sheet flex min-h-0 w-full flex-col">
      <ThreadResizer />
      <header className="column-head flex shrink-0 items-center gap-2 px-3 py-2">
        <button
          type="button"
          className={`${BUTTON} @min-[700px]:hidden`}
          aria-label="Back to the conversation"
          onClick={onClose}
        >
          <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
        </button>
        <h2 className="min-w-0 flex-1 text-base font-semibold">Thread</h2>
        <button
          type="button"
          className={`${BUTTON} @max-[700px]:hidden`}
          aria-label="Close thread"
          title="Close (Esc)"
          onClick={onClose}
        >
          <XMarkIcon aria-hidden="true" className="h-4 w-4" />
        </button>
      </header>
      <ConversationPane
        channel={channel}
        rootId={rootId}
        target={target}
        onGone={channel.withEcho ? onClose : undefined}
      />
    </aside>
  )
}
