/**
 * The message a link points at, in a conversation that may already be open: it is loaded if it is far
 * away, gone to, marked for a moment and said to a screen reader. Following the same link again is a new
 * visit, so it does all of that again.
 */
import type { Message } from '@rocketflare/shared/messages/index'
import type { PageParam } from '@rocketflare/shared/messages/window'
import { useEffect, useRef, useState } from 'react'
import { linkStep } from './place'

const MARK_MS = 4000

export interface Visit {
  /** New each time a link is followed. */
  key: object | undefined
  target: number | undefined
}

export function useLinked({
  visit,
  messages,
  loaded,
  jumpTo,
  goTo,
}: {
  visit: Visit
  messages: readonly Message[]
  loaded: boolean
  jumpTo: (param: PageParam) => Promise<unknown>
  goTo: (seq: number) => void
}) {
  const { key, target } = visit
  const linked = target === undefined ? undefined : messages.find(m => m.seq === target)
  const [faded, setFaded] = useState<object>()
  // The first visit is where the list opens, unless what was held already does not reach it; later ones
  // are gone to from here.
  const seen = useRef(loaded && target !== undefined && !linked ? undefined : key)
  const asked = useRef<object>(undefined)
  useEffect(() => {
    if (!loaded || key === seen.current) return
    const step = linkStep(target, linked !== undefined, asked.current === key)
    if (step === 'wait') return
    if (step === 'load' && target !== undefined) {
      asked.current = key
      jumpTo({ around: target }).catch(() => {
        // Not to be gone to later, when the reader's own scrolling brings it.
        seen.current = key
      })
      return
    }
    seen.current = key
    if (step === 'go' && target !== undefined) goTo(target)
  }, [loaded, key, target, linked, jumpTo, goTo])

  const present = linked !== undefined
  useEffect(() => {
    if (!key || !present) return
    const timer = setTimeout(() => setFaded(key), MARK_MS)
    return () => clearTimeout(timer)
  }, [key, present])

  return { mark: key && faded === key ? undefined : target, message: linked }
}
