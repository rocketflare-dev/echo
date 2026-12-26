/** When the app is covered, and when a person has to prove who they are again. */

export interface LockState {
  /** Nothing of the app shows until the person passes. */
  locked: boolean
  /** Nothing of the app shows: locked, or not in front, where the phone may take its picture. */
  covered: boolean
  awaySince: number | null
}

/** A fresh start of the app always asks. */
export const FRESH: LockState = { locked: true, covered: true, awaySince: null }

export type LockEvent =
  | { type: 'away'; now: number }
  | { type: 'back'; now: number; graceMs: number }
  | { type: 'passed'; now: number }

export function nextLock(state: LockState, event: LockEvent): LockState {
  switch (event.type) {
    case 'away':
      return { ...state, covered: true, awaySince: state.awaySince ?? event.now }
    case 'back': {
      const away = state.awaySince === null ? 0 : event.now - state.awaySince
      // A clock set back must not shorten the time away.
      const locked = state.locked || away < 0 || away >= event.graceMs
      return { locked, covered: locked, awaySince: null }
    }
    case 'passed': {
      // The phone's own PIN screen covers the app, so its answer can come before the app is back.
      const away = state.awaySince !== null
      return { locked: false, covered: away, awaySince: away ? event.now : null }
    }
  }
}
