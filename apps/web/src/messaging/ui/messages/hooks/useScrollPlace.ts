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
  const anchor = useRef<{ key: string; delta: number }>(null)
  const [following, setFollowing] = useState(true)

  const measure = useCallback(() => {
    const el = ref.current
    // Hidden behind a thread on a phone: nothing in it is being seen.
    if (!el || !landed.current || el.checkVisibility?.() === false) return
    atBottom.current =
      newestLoaded && el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_SLACK
    setFollowing(atBottom.current)
    const rows = [...rowsOf(el)]
    const first = rows.find(row => row.offsetTop + row.offsetHeight > el.scrollTop)
    anchor.current = first
      ? { key: first.dataset.row as string, delta: first.offsetTop - el.scrollTop }
      : null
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

  // The list shrinks when the box grows or a line shows above it: stay at the bottom.
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (landed.current && atBottom.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [atBottom])

  const toBottom = useCallback(() => {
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
    el.scrollTop = target.offsetTop
    measure()
  }, [measure])

  return { ref, following, measure, toBottom, toTarget }
}
