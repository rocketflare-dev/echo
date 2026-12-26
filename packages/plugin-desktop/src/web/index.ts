/**
 * `./web`: what a page of the app may ask of the installed app around it. In an ordinary browser each
 * call uses the browser's own way of doing it, or answers `unavailable`, so pages need no check.
 *
 * No call throws, and none is ever sent twice.
 */
import type { BridgeArgs, BridgeRefusal, Capabilities } from '../contracts/bridge'
import { createClient, type PageWindow } from './client'

export type Outcome = { ok: true } | { ok: false; why: BridgeRefusal }

// Looked up at each call: a server render has no window.
const client = () =>
  createClient(typeof window === 'undefined' ? null : (window as unknown as PageWindow))

/** Open the share sheet. `ok` means it opened, not that anything was sent. */
export const share = (what: BridgeArgs<'share'>): Promise<Outcome> => client().act('share', what)

/** Open another site, or a `mailto:`, `tel:` or `sms:` address, outside the app. */
export const openExternal = (url: string): Promise<Outcome> => client().act('openExternal', { url })

/** Say that the person now has `count` unread notifications, after a page changed that. */
export const badge = (count: number): Promise<Outcome> => client().act('badge', { count })

/** Which calls work here, and in which shell: null in a browser. */
export const capabilities = (): Promise<Capabilities> => client().capabilities()
