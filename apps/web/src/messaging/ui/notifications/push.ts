/**
 * This browser as a device that notifications reach: the service worker, the push subscription and
 * what is remembered about them. Loaded at start (`NotificationsKeeper`), so it stays small.
 *
 * A person switches it on by a click, and only then is the browser asked. It stays switched on for
 * this browser until turned off there: signing out drops the subscription, and the next person to
 * sign in gets a new one.
 */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  notificationSettingsSchema,
  type RegisterDevice,
  testTag,
} from '@rocketflare/shared/notifications/index'
import { recall, remember } from '../remember'
import { inDesktopApp } from './desktop'

export const NOTIFICATIONS_API = '/api/messaging/notifications'
/** `on` or `off`; unset until a person chooses here. */
const SWITCH = 'echo.push'
/** Whose subscription this browser holds. */
const OWNER = 'echo.push.user'

export type PushSupport = 'ready' | 'desktop' | 'ios' | 'unsupported'

/** An iPhone or iPad offers push only to a site added to the home screen. */
export function pushSupport(): PushSupport {
  // The desktop app shows its own (`./desktop.ts`).
  if (inDesktopApp()) return 'desktop'
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    // An iPad says it is a Mac, but no Mac has a touch screen.
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  const installed =
    (navigator as { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true
  if (ios && !installed) return 'ios'
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
    ? 'ready'
    : 'unsupported'
}

export const switchedOff = () => recall(SWITCH) === 'off'

/** Counts sign-outs, so a subscription still being made for someone who left is dropped. */
let signedOut = 0

async function heldSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration()
  return (await registration?.pushManager.getSubscription()) ?? null
}

/** What this browser does now, for a browser that supports push. */
export async function deviceState(): Promise<'on' | 'off' | 'blocked'> {
  if (Notification.permission === 'denied') return 'blocked'
  if (Notification.permission !== 'granted' || switchedOff()) return 'off'
  return (await heldSubscription()) ? 'on' : 'off'
}

function keyBytes(key: string) {
  const text = atob(key.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(text, char => char.charCodeAt(0))
}

/** A browser that does not say which key it used is taken at its word. */
function madeWith(subscription: PushSubscription, key: Uint8Array) {
  const held = subscription.options?.applicationServerKey
  if (!held) return true
  const bytes = new Uint8Array(held)
  return bytes.length === key.length && bytes.every((byte, i) => byte === key[i])
}

async function subscribe(userId: string, publicKey: string, quiet: boolean) {
  const since = signedOut
  await navigator.serviceWorker.register('/sw.js')
  const registration = await navigator.serviceWorker.ready
  const key = keyBytes(publicKey)
  let subscription = await registration.pushManager.getSubscription()
  const owner = recall(OWNER)
  if (subscription && ((owner && owner !== userId) || !madeWith(subscription, key))) {
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  })
  if (since !== signedOut) {
    await subscription.unsubscribe()
    return
  }
  const { endpoint, keys } = subscription.toJSON()
  try {
    await api.post(`${NOTIFICATIONS_API}/devices`, { endpoint, keys } as RegisterDevice, {
      showErrorToast: !quiet,
    })
  } catch (error) {
    // A subscription the server does not know would look switched on and get nothing.
    if (!quiet) await subscription.unsubscribe()
    throw error
  }
  remember(OWNER, userId)
}

/** Call from a click only: the browser's own question comes first, while the click still counts. */
export async function turnOn(userId: string, publicKey: string) {
  if ((await Notification.requestPermission()) !== 'granted') return
  await subscribe(userId, publicKey, false)
  remember(SWITCH, 'on')
}

export async function turnOff() {
  remember(SWITCH, 'off')
  const subscription = await heldSubscription()
  if (!subscription) return
  try {
    await api.post(`${NOTIFICATIONS_API}/devices/remove`, { endpoint: subscription.endpoint })
  } finally {
    await subscription.unsubscribe()
  }
}

/** The computer or phone itself, whose own settings can hide what the browser was sent. */
export function hiddenBy(): string {
  const { userAgent } = navigator
  if (/iPad|iPhone|iPod/.test(userAgent))
    return 'In Settings, open Notifications, then Echo, and allow them. Check that Focus is off.'
  if (/Macintosh/.test(userAgent))
    return 'In System Settings, open Notifications, then your browser, and allow them. Check that Focus is off.'
  if (/Windows/.test(userAgent))
    return 'In Settings, open System, then Notifications, and turn on your browser. Check that Do not disturb is off.'
  return "Allow notifications for your browser in this device's settings, and check that Do not disturb is off."
}

const TEST_WAIT_MS = 20_000

/** Sends a test here. `true` once this browser has it; `false` when it has not come in time. */
export async function testDevice(): Promise<boolean> {
  const subscription = await heldSubscription()
  if (!subscription) throw new Error('This browser is not signed up')
  // The worker may be the one of an earlier release, which does not answer.
  await (await navigator.serviceWorker.getRegistration())?.update?.().catch(() => {})
  const nonce = crypto.randomUUID()
  const { serviceWorker } = navigator
  const waiting = new AbortController()
  const arrived = new Promise<boolean>(resolve => {
    serviceWorker.addEventListener(
      'message',
      ({ data }: MessageEvent) => {
        if (data?.type === 'echo:arrived' && data.tag === testTag(nonce)) resolve(true)
      },
      { signal: waiting.signal }
    )
    serviceWorker.startMessages?.()
    const timer = setTimeout(() => resolve(false), TEST_WAIT_MS)
    waiting.signal.addEventListener('abort', () => clearTimeout(timer))
  })
  try {
    await api.post(
      `${NOTIFICATIONS_API}/test`,
      { endpoint: subscription.endpoint, nonce },
      { showErrorToast: false }
    )
    return await arrived
  } finally {
    waiting.abort()
  }
}

/** Each time Echo opens signed in: tells the server this browser is still there. */
export async function renewDevice(userId: string) {
  if (pushSupport() !== 'ready' || Notification.permission !== 'granted' || switchedOff()) return
  // With storage blocked nothing says it was switched on, so the subscription itself does.
  if (recall(SWITCH) !== 'on' && !(await heldSubscription())) return
  const { publicKey } = await api.get(`${NOTIFICATIONS_API}/settings`, {
    schema: notificationSettingsSchema,
  })
  if (publicKey) await subscribe(userId, publicKey, true)
}

/** Nobody is signed in: nothing more may arrive. The server is not asked, having no session. */
export async function dropDevice() {
  signedOut += 1
  if (!('serviceWorker' in navigator)) return
  await (await heldSubscription().catch(() => null))?.unsubscribe()
}
