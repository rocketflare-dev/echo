import {
  authenticateAsync,
  getEnrolledLevelAsync,
  type LocalAuthenticationError,
  SecurityLevel,
} from 'expo-local-authentication'
import { Platform } from 'react-native'

/** What the phone asks for, in its own words. */
export const PROOFS =
  Platform.OS === 'ios' ? 'Face ID, Touch ID or passcode' : 'fingerprint, face or PIN'

/** `unavailable`: the phone has no fingerprint, face or PIN to ask for. */
export type Proof = 'passed' | 'cancelled' | 'unavailable'

const NOTHING_TO_ASK = new Set<LocalAuthenticationError>(['not_enrolled', 'passcode_not_set'])

let asking: Promise<Proof> | null = null
const passed = new Set<() => void>()

/** Hears of every pass, whoever asked. */
export function onPassed(listener: () => void): () => void {
  passed.add(listener)
  return () => {
    passed.delete(listener)
  }
}

/** The question on screen now, if any. */
export const questionNow = () => asking

/**
 * Ask for the fingerprint, the face or the phone's PIN, once, for one action. It works whether or not
 * the app's own lock is on. `reason` is shown to the person: "Approve this payment".
 */
export async function askPerson(reason: string): Promise<Proof> {
  // One at a time, and never one answer for two: each action was agreed to in its own words.
  while (asking) await asking
  const mine = ask(reason).finally(() => {
    asking = null
  })
  asking = mine
  const proof = await mine
  if (proof === 'passed') for (const listener of passed) listener()
  return proof
}

async function ask(reason: string): Promise<Proof> {
  try {
    if ((await getEnrolledLevelAsync()) === SecurityLevel.NONE) return 'unavailable'
    const result = await authenticateAsync({ promptMessage: reason, cancelLabel: 'Cancel' })
    if (result.success) return 'passed'
    return NOTHING_TO_ASK.has(result.error) ? 'unavailable' : 'cancelled'
  } catch {
    return 'cancelled'
  }
}
