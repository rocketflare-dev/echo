/**
 * Where the reader is in the list. They open on the "New" line or at the bottom; at the bottom they
 * follow new messages; anywhere else what they are reading stays put, whatever loads around it.
 */
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

const BOTTOM_SLACK = 32

const rowsOf = (el: HTMLElement) => el.querySelectorAll<HTMLElement>('[data-row]')

export function useScrollPlace({
  atBottom,
  loaded,
  newestLoaded,
  content,
  onSeen,
}: {
  atBottom: RefObject<boolean>
  loaded: boolean
  newestLoaded: boolean
  /** Changes whenever the rows do. */
  content: unknown
  /** The newest message on screen or above it. */
  onSeen: (seq: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const landed = useRef(false)
  /** The first row on screen, and how far below the top edge it starts. */
  const anchor = useRef<{ key: string; delta: number; height: number }>(null)
  /** Where a resize put the list. Until the reader scrolls from there, their row stays the anchor. */
  const held = useRef<number>(null)
  /** The width the anchor was taken at: at another one, a scroll is the browser's, not the reader's. */
  const width = useRef<number>(null)
  const [following, setFollowing] = useState(true)

  const measure = useCallback(() => {
    const el = ref.current
    // Hidden behind a thread on a phone: nothing in it is being seen.
    if (!el || !landed.current || el.checkVisibility?.() === false) return
    const rows = [...rowsOf(el)]
    width.current ??= el.clientWidth
    if (el.scrollTop !== held.current && el.clientWidth === width.current) {
      held.current = null
      atBottom.current =
        newestLoaded && el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_SLACK
      setFollowing(atBottom.current)
      const first = rows.find(row => row.offsetTop + row.offsetHeight > el.scrollTop)
      anchor.current = first
        ? {
            key: first.dataset.row as string,
            delta: first.offsetTop - el.scrollTop,
            height: first.offsetHeight,
          }
        : null
    }
    const bottom = el.getBoundingClientRect().bottom
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i] as HTMLElement
      if (row.dataset.seq && row.getBoundingClientRect().top <= bottom) {
        onSeen(Number(row.dataset.seq))
        break
      }
    }
  }, [atBottom, newestLoaded, onSeen])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `content` says the rows moved
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !loaded) return
    if (!landed.current) {
      const line =
        el.querySelector<HTMLElement>('[data-target]') ??
        el.querySelector<HTMLElement>('[data-new-line]')
      el.scrollTop = line ? line.offsetTop : el.scrollHeight
      landed.current = true
    } else if (atBottom.current && newestLoaded) {
      el.scrollTop = el.scrollHeight
    } else if (anchor.current) {
      const row = [...rowsOf(el)].find(one => one.dataset.row === anchor.current?.key)
      if (row) el.scrollTop = row.offsetTop - anchor.current.delta
    }
    measure()
  }, [content, loaded, measure])

  // The list changes size when the box grows, or the thread beside it is dragged: stay at the bottom,
  // or on the row being read.
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (!landed.current || el.clientHeight === 0) return
      width.current = el.clientWidth
      if (atBottom.current) el.scrollTop = el.scrollHeight
      else if (anchor.current) {
        const { key, delta, height } = anchor.current
        const row = [...rowsOf(el)].find(one => one.dataset.row === key)
        if (!row) return
        // A row cut by the top edge wraps anew: keep the same part of it there.
        const rewrapped = delta < 0 && height > 0 ? row.offsetHeight / height : 1
        el.scrollTop = row.offsetTop - delta * rewrapped
        held.current = el.scrollTop
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [atBottom])

  const toBottom = useCallback(() => {
    held.current = null
    atBottom.current = true
    setFollowing(true)
    const el = ref.current
    if (el) el.scrollTop = el.scrollHeight
  }, [atBottom])

  /** To the linked message, wherever the reader was. */
  const toTarget = useCallback(() => {
    const el = ref.current
    const target = el?.querySelector<HTMLElement>('[data-target]')
    if (!el || !target) return
    held.current = null
    el.scrollTop = target.offsetTop
    measure()
  }, [measure])

  /** The message being changed, all of it above the box that has just grown to hold it. */
  const toEditing = useCallback(() => {
    const el = ref.current
    const row = el?.querySelector<HTMLElement>('[data-editing]')
    if (!el || !row) return
    const top = row.offsetTop
    const bottom = top + row.offsetHeight - el.clientHeight
    if (el.scrollTop >= bottom && el.scrollTop <= top) return
    held.current = null
    el.scrollTop = Math.min(top, bottom > el.scrollTop ? bottom : top)
    measure()
  }, [measure])

  return { ref, following, measure, toBottom, toTarget, toEditing }
}
