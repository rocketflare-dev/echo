/** Which messages are on the screen now. The list draws many more, so being drawn does not say it. */
import { createContext, useContext, useSyncExternalStore } from 'react'

/** What is only scrolled past is not worth asking anything for; nor is the top of a list on its way to its end. */
export const RESTS_MS = 150

export function createOnScreen(restsMs = RESTS_MS) {
  const listeners = new Set<() => void>()
  let shown: ReadonlySet<string> = new Set()
  let next: readonly string[] = []
  let uncovered = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const settle = () => {
    shown = new Set(uncovered ? next : [])
    for (const listener of listeners) listener()
  }
  const soon = () => {
    clearTimeout(timer)
    timer = setTimeout(settle, restsMs)
  }
  return {
    has: (id: string) => shown.has(id),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    show(ids: readonly string[]) {
      next = ids
      soon()
    },
    /** Whether the list itself can be seen. */
    uncover(now: boolean) {
      uncovered = now
      soon()
    },
    stop: () => clearTimeout(timer),
  }
}

/** Outside a list nothing counts as on the screen. */
export const OnScreen = createContext(createOnScreen())

export function useOnScreen(messageId: string): boolean {
  const { has, subscribe } = useContext(OnScreen)
  return useSyncExternalStore(subscribe, () => has(messageId))
}
