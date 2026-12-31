import { type FlingMode, flingModeSchema } from '@rocketflare/shared/fling/index'
import { useCallback, useState } from 'react'

const KEY = 'echo.flingMode'

/** Site or review, whichever they looked at last, kept in this browser. */
export function useRememberedMode(): [FlingMode, (mode: FlingMode) => void] {
  const [mode, setMode] = useState<FlingMode>(() => {
    try {
      return flingModeSchema.catch('site').parse(localStorage.getItem(KEY))
    } catch {
      return 'site'
    }
  })
  const remember = useCallback((next: FlingMode) => {
    setMode(next)
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // Storage is blocked: it is remembered until the page goes.
    }
  }, [])
  return [mode, remember]
}
