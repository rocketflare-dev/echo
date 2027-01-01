/** The offer to connect, put away on this phone: under every message at once. */
import * as SecureStore from 'expo-secure-store'
import { useSyncExternalStore } from 'react'

const KEY = 'echo.gantry-connect-away'
const listeners = new Set<() => void>()
/** Until the phone has said, it counts as put away: nothing comes and goes again. */
let away = true
let asked = false

function set(now: boolean) {
  away = now
  for (const listener of listeners) listener()
}

function putAway() {
  set(true)
  SecureStore.setItemAsync(KEY, 'yes').catch(() => {})
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!asked) {
    asked = true
    SecureStore.getItemAsync(KEY).then(
      held => set(held !== null),
      () => set(false)
    )
  }
  return () => void listeners.delete(listener)
}

export const useOfferAway = () => [useSyncExternalStore(subscribe, () => away), putAway] as const
