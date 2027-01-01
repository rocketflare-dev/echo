/**
 * This phone's notifications: the native module (`modules/push`), and whether they are on. The phone makes its own
 * keys, so that Google or Apple, which passes a notification on, cannot read it.
 */
import type { MobileApi } from '@rocketflare/plugin-mobile/native'
import type { RegisterPhone } from '@rocketflare/shared/android-push/index'
import { type NativeModule, requireOptionalNativeModule } from 'expo'
import { randomUUID } from 'expo-crypto'
import { useEffect, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { routes } from '../server/routes'
import { askPermission } from './ask-permission'

interface PhoneState {
  /** This phone has keys. */
  on: boolean
  /** The phone would show one. */
  allowed: boolean
  token: string | null
}

declare class PushNative extends NativeModule<{ onOpened(event: { url: string }): void }> {
  state(): PhoneState
  /** An iPhone's alone: Android is asked in `ask-permission.android.ts`. */
  askPermission?(): Promise<boolean>
  register(): Promise<RegisterPhone>
  forget(): Promise<void>
  hideWords(hide: boolean): void
  clear(channelId: string): void
  openSettings(): void
  takeOpened(): string | null
}

const native = requireOptionalNativeModule<PushNative>('Push')

const NONE: PhoneState = { on: false, allowed: false, token: null }
let state = native?.state() ?? NONE
const heard = new Set<() => void>()

function look() {
  const next = native?.state() ?? NONE
  if (next.on === state.on && next.allowed === state.allowed && next.token === state.token) return
  state = next
  for (const hear of heard) hear()
}

/** `null`: this phone cannot. */
export function usePhoneState(): PhoneState | null {
  const now = useSyncExternalStore(
    hear => {
      heard.add(hear)
      return () => heard.delete(hear)
    },
    () => state
  )
  // They may have been in the phone's settings.
  useEffect(() => {
    const sub = AppState.addEventListener('change', app => {
      if (app === 'active') look()
    })
    return () => sub.remove()
  }, [])
  return native ? now : null
}

/** Counts endings, so that a phone still signing up for someone who left is forgotten again. */
let ended = 0

/** Tell the server where this phone is, in the workspace that is open. */
export async function signUp(api: MobileApi) {
  if (!native) return
  const at = ended
  const phone = await native.register()
  if (at !== ended) return native.forget()
  await api.ask(routes.registerPush, { body: phone })
  look()
}

export type Turned = 'on' | 'off' | 'refused'

/** Asks the person, where the phone has them asked. */
export async function turnOn(api: MobileApi): Promise<Turned> {
  await (native?.askPermission?.() ?? askPermission())
  look()
  if (!state.allowed) return 'refused'
  const wasOn = state.on
  try {
    await signUp(api)
  } catch (error) {
    if (!wasOn) await forget()
    throw error
  }
  return 'on'
}

export async function turnOff(api: MobileApi): Promise<Turned> {
  const { token } = state
  // Off at once. Google or Apple tells the server of a phone that it could not.
  await forget()
  if (token) await api.ask(routes.removePush, { body: { token } }).catch(() => {})
  return 'off'
}

/** Nothing more is shown, and nothing that still arrives can be read. */
export async function forget() {
  ended++
  await native?.forget()
  look()
}

export async function sendTest(api: MobileApi) {
  const { token } = state
  if (token) await api.ask(routes.testPush, { body: { token, nonce: randomUUID() } })
}

/** With the app's lock on, a notification says only that there is a message. */
export const hideWords = (hide: boolean) => native?.hideWords(hide)
export const openPhoneSettings = () => native?.openSettings()
/** The conversation is on the screen: its notifications have nothing more to say. */
export const clearShown = (channelId: string) => native?.clear(channelId)

/** The notification that was tapped, kept while its workspace opens, which builds every screen again. */
let waiting: string | null = null
export function takeTapped(): string | null {
  const url = native?.takeOpened() ?? waiting
  waiting = null
  return url
}
export const keepTapped = (url: string) => {
  waiting = url
}
export function onTapped(hear: (url: string) => void): () => void {
  const sub = native?.addListener('onOpened', ({ url }) => hear(url))
  return () => sub?.remove()
}
