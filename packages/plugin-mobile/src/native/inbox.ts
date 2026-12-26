import { isSameOriginPath } from '@rocketflare/kit-contracts/identity/auth'
import type { Notification } from '@rocketflare/kit-contracts/notifications'
import { z } from 'zod'
import type { MobileConfig } from './config'

/** An agent waits for an answer. The body is its question. */
export const ASK_TYPE = 'agent_run_awaiting_input'
export const INBOX_KEY = ['mobile', 'inbox']

const askSchema = z.object({ runId: z.uuid(), interruptId: z.uuid().optional() })

export type NotificationTarget =
  | { to: 'decision'; runId: string; interruptId: string }
  | { to: 'web'; path: string }
  | null

/** Where a notification leads, or null when it says all there is to say. */
export function notificationTarget(
  { type, data }: Pick<Notification, 'type' | 'data'>,
  links: MobileConfig['notificationLinks'] = {}
): NotificationTarget {
  const own = Object.hasOwn(links, type) ? links[type] : undefined
  if (own) {
    const path = own(data)
    return path && isSameOriginPath(path) ? { to: 'web', path } : null
  }
  if (type !== ASK_TYPE) return null
  const ask = askSchema.safeParse(data)
  if (!ask.success) return null
  const { runId, interruptId } = ask.data
  return interruptId
    ? { to: 'decision', runId, interruptId }
    : { to: 'web', path: `/agents/runs/${runId}` }
}

/** "5 min", "3 h", "2 d", then the date. */
export function ago(date: Date, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes} min`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} h`
  if (minutes < 60 * 24 * 7) return `${Math.floor(minutes / (60 * 24))} d`
  return date.toLocaleDateString()
}
