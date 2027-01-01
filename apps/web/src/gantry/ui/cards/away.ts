/** The offer to connect, put away in this browser: under every message at once. */
import { useSyncExternalStore } from 'react'

const KEY = 'gantry-connect-away'
const listeners = new Set<() => void>()
/** For a browser that keeps nothing. */
let here = false

function away() {
  try {
    return here || localStorage.getItem(KEY) !== null
  } catch {
    return here
  }
}

function putAway() {
  here = true
  try {
    localStorage.setItem(KEY, '1')
  } catch {
    // Until the page is loaded again.
  }
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useOfferAway = () => [useSyncExternalStore(subscribe, away), putAway] as const
