import { ArrowLeftIcon, XMarkIcon } from '@heroicons/react/24/outline'
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react'
import { EdgeResizer } from './EdgeResizer'

const BUTTON = 'btn btn-ghost btn-sm btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11'

/**
 * The third column: a thread, a person's profile, or a channel's decisions. Esc goes back, to the thread below a profile or
 * else to the conversation. Where both columns do not fit it is the area, with the same way back.
 */
export function SidePanel({
  title,
  showing,
  takesFocus = false,
  onBack,
  onClose,
  children,
}: {
  title: 'Thread' | 'Profile' | 'Decisions'
  /** What is open, so that a change of it is seen. */
  showing: string
  /** The panel itself is focused, when nothing in it takes the focus. */
  takesFocus?: boolean
  /** To the thread this lies over. */
  onBack?: () => void
  onClose: () => void
  children: ReactNode
}) {
  const panel = useRef<HTMLElement>(null)
  const leave = onBack ?? onClose
  const name = title.toLowerCase()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A list, an editor or a dialog that took the key first keeps it.
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]'))
        leave()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [leave])

  // Closing puts focus back where the panel was opened from. Read before anything in it is focused.
  const opener = useRef<HTMLElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `showing` is what makes it look again
  useLayoutEffect(() => {
    const from = document.activeElement
    if (from instanceof HTMLElement && from !== document.body && !panel.current?.contains(from))
      opener.current = from
    if (takesFocus) panel.current?.focus({ preventScroll: true })
  }, [showing, takesFocus])
  useEffect(
    () => () => {
      const from = opener.current
      if (from?.isConnected) requestAnimationFrame(() => from.focus())
    },
    []
  )

  return (
    <aside
      ref={panel}
      aria-label={title}
      tabIndex={-1}
      className="thread-sheet flex min-h-0 w-full flex-col outline-none"
    >
      {/* The messages keep 380px (`.thread-sheet` in `ui/index.css`). One width for all it shows. */}
      <EdgeResizer
        label={`Resize the ${name}`}
        storageKey="echo.threadWidth"
        property="--thread-width"
        edge="left"
        initial={384}
        min={320}
        leaves={380}
      />
      <header className="column-head flex shrink-0 items-center gap-2 px-3 py-2">
        <button
          type="button"
          className={`${BUTTON} ${onBack ? '' : '@min-[700px]:hidden'}`}
          aria-label={onBack ? 'Back to the thread' : 'Back to the conversation'}
          title={onBack && 'Back to the thread (Esc)'}
          onClick={leave}
        >
          <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
        </button>
        <h2 className="min-w-0 flex-1 text-base font-semibold">{title}</h2>
        <button
          type="button"
          className={`${BUTTON} @max-[700px]:hidden`}
          aria-label={`Close ${name}`}
          title={onBack ? 'Close' : 'Close (Esc)'}
          onClick={onClose}
        >
          <XMarkIcon aria-hidden="true" className="h-4 w-4" />
        </button>
      </header>
      {children}
    </aside>
  )
}
