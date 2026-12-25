/**
 * The edge of a column, to drag: the thread's left one, the navigation panel's right one. It is the
 * column's own child. The width goes on the column as a custom property, so a drag redraws no list;
 * `ui/index.css` keeps it within the room there is.
 */
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from 'react'
import { recall, remember } from './remember'

const STEP = 24

export interface EdgeResizerProps {
  label: string
  /** Where the width is remembered, and the custom property it is drawn with. */
  storageKey: string
  property: `--${string}`
  /** Which edge of the column this is. */
  edge: 'left' | 'right'
  initial: number
  min: number
  max?: number
  /** What the rest of the area keeps. */
  leaves: number
  /** The area the column shares; its parent when not named. */
  area?: (column: HTMLElement) => HTMLElement | null
}

export function EdgeResizer({
  label,
  storageKey,
  property,
  edge,
  initial,
  min,
  max: most = Number.POSITIVE_INFINITY,
  leaves,
  area = column => column.parentElement,
}: EdgeResizerProps) {
  const handle = useRef<HTMLDivElement>(null)
  /** What the person chose; a narrower window shows less without forgetting it. */
  const [wanted, setWanted] = useState(() => {
    const width = Number(recall(storageKey))
    return Number.isFinite(width) && width >= min ? Math.round(width) : initial
  })
  const [room, setRoom] = useState(() => window.innerWidth)
  const drag = useRef<{ x: number; from: number; width: number }>(null)

  const max = Math.max(min, Math.min(most, room - leaves))
  const within = (width: number) => Math.round(Math.min(max, Math.max(min, width)))
  const shown = within(wanted)
  const grows = edge === 'left' ? -1 : 1

  const draw = (width: number) =>
    handle.current?.parentElement?.style.setProperty(property, `${width}px`)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `draw` reads only the ref
  useLayoutEffect(() => {
    draw(wanted)
  }, [wanted])

  // biome-ignore lint/correctness/useExhaustiveDependencies: the area is the same for a column's life
  useLayoutEffect(() => {
    const column = handle.current?.parentElement
    const shared = column && area(column)
    if (!shared) return
    const measure = () => setRoom(shared.clientWidth || window.innerWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(shared)
    return () => observer.disconnect()
  }, [])

  const choose = (width: number) => {
    setWanted(width)
    remember(storageKey, String(width))
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const next = {
      ArrowLeft: shown - STEP * grows,
      ArrowRight: shown + STEP * grows,
      Home: min,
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
    drag.current.width = within(drag.current.from + (e.clientX - drag.current.x) * grows)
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
      aria-label={label}
      aria-valuenow={shown}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title="Drag to resize. Double-click to reset"
      className="edge-resizer"
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onRelease}
      onDoubleClick={() => choose(initial)}
    />
  )
}
