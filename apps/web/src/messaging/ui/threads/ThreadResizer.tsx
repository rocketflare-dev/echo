/**
 * The thread's left edge, to drag. The width goes on the panel as `--thread-width`, so a drag redraws
 * neither list; `.thread-sheet` in `ui/index.css` keeps it within the room there is.
 */
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from 'react'

const KEY = 'echo.threadWidth'
const DEFAULT = 384
const MIN = 320
/** What the messages keep. */
const MESSAGES_MIN = 380
const STEP = 24

function stored(): number {
  try {
    const width = Number(localStorage.getItem(KEY))
    return Number.isFinite(width) && width >= MIN ? Math.round(width) : DEFAULT
  } catch {
    return DEFAULT
  }
}

function store(width: number) {
  try {
    localStorage.setItem(KEY, String(width))
  } catch {
    // Private windows and full storage: the width lasts until the thread closes.
  }
}

export function ThreadResizer() {
  const handle = useRef<HTMLDivElement>(null)
  /** What the person chose; a narrower window shows less without forgetting it. */
  const [wanted, setWanted] = useState(stored)
  const [room, setRoom] = useState(() => window.innerWidth)
  const drag = useRef<{ x: number; from: number; width: number }>(null)

  const max = Math.max(MIN, room - MESSAGES_MIN)
  const within = (width: number) => Math.round(Math.min(max, Math.max(MIN, width)))
  const shown = within(wanted)

  const draw = (width: number) =>
    handle.current?.parentElement?.style.setProperty('--thread-width', `${width}px`)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `draw` reads only the ref
  useLayoutEffect(() => {
    draw(wanted)
  }, [wanted])

  useLayoutEffect(() => {
    const area = handle.current?.parentElement?.parentElement
    if (!area) return
    const measure = () => setRoom(area.clientWidth || window.innerWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    return () => observer.disconnect()
  }, [])

  const choose = (width: number) => {
    setWanted(width)
    store(width)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const next = {
      ArrowLeft: shown + STEP,
      ArrowRight: shown - STEP,
      Home: MIN,
      End: max,
    }[e.key]
    if (next === undefined) return
    e.preventDefault()
    choose(within(next))
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    // Selects no text; it also keeps the focus from moving, so move it.
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.dataset.dragging = ''
    drag.current = { x: e.clientX, from: shown, width: shown }
  }
  const onPointerMove = (e: PointerEvent) => {
    if (!drag.current) return
    drag.current.width = within(drag.current.from + drag.current.x - e.clientX)
    draw(drag.current.width)
  }
  // Also when the drag is cancelled.
  const onRelease = (e: PointerEvent<HTMLDivElement>) => {
    const done = drag.current
    drag.current = null
    delete e.currentTarget.dataset.dragging
    if (done && done.width !== done.from) choose(done.width)
  }

  return (
    <div
      ref={handle}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the thread"
      aria-valuenow={shown}
      aria-valuemin={MIN}
      aria-valuemax={max}
      tabIndex={0}
      title="Drag to resize. Double-click to reset"
      className="thread-resizer"
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onRelease}
      onDoubleClick={() => choose(DEFAULT)}
    />
  )
}
