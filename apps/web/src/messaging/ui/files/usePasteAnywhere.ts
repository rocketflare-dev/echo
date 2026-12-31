import { type RefObject, useEffect, useRef } from 'react'
import { pastedFiles } from './paste'

/** The conversation or thread last clicked in, where two stand side by side. */
let lastPane: Element | null = null

const typesIn = (at: EventTarget | null) =>
  at instanceof Element && !!at.closest('input, textarea, select, [contenteditable="true"]')

/**
 * Files pasted while nothing is being written in: they go to the conversation last clicked in, or to the channel
 * (`first`) when that is neither. A box that is written in takes its own.
 */
export function usePasteAnywhere(
  pane: RefObject<HTMLElement | null>,
  { enabled, first }: { enabled: boolean; first: boolean },
  onFiles: (files: File[]) => void
) {
  const take = useRef(onFiles)
  take.current = onFiles
  useEffect(() => {
    const el = pane.current
    if (!el) return
    const clicked = () => {
      lastPane = el
    }
    el.addEventListener('pointerdown', clicked, true)
    return () => {
      el.removeEventListener('pointerdown', clicked, true)
      if (lastPane === el) lastPane = null
    }
  }, [pane])
  useEffect(() => {
    if (!enabled) return
    const pasted = (event: ClipboardEvent) => {
      if (event.defaultPrevented || typesIn(event.target) || typesIn(document.activeElement)) return
      // What is open over the page is what is being used.
      if (document.querySelector('dialog[open], [role="dialog"]')) return
      if (lastPane ? lastPane !== pane.current : !first) return
      const files = pastedFiles(event.clipboardData)
      if (!files.length) return
      event.preventDefault()
      take.current(files)
    }
    document.addEventListener('paste', pasted)
    return () => document.removeEventListener('paste', pasted)
  }, [enabled, first, pane])
}
