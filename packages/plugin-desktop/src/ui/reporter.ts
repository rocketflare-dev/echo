/** Which notifications the desktop app is told of, and when. No React, so a test can run it. */
import { NOTIFY_CALL, type NotifyArgs } from '../contracts/notify'
import { type Shell, send } from './shell'

export interface Unread {
  id: string
  title: string
  body: string | null
  type: string
  data: Record<string, unknown>
  createdAt: Date
}

/** The page each notification type opens, or null for the list of notifications. */
export type NotificationLinks = Readonly<
  Record<string, (data: Record<string, unknown>) => string | null>
>

const LIST = '/notifications'

function pageFor({ type, data }: Unread, links: NotificationLinks): string {
  const own = Object.hasOwn(links, type) ? links[type]?.(data) : null
  if (own) return own
  // The kit's one type with a page of its own.
  return type === 'agent_run_awaiting_input' && typeof data.runId === 'string'
    ? `/agents/runs/${encodeURIComponent(data.runId)}`
    : LIST
}

/** More than this at once is one notification that says how many. */
const MOST = 3

/**
 * Tells the app of each unread notification once. What was unread when the page opened is not news,
 * and neither is what is older than that: a list that was cut off shows old ones as others are read.
 */
export function createReporter(
  shell: Shell,
  { links = {}, now = Date.now }: { links?: NotificationLinks; now?: () => number } = {}
) {
  const since = now()
  let seen: Set<string> | null = null
  let count = -1
  return {
    unread(list: readonly Unread[]) {
      const known = seen
      seen = new Set([...(known ?? []), ...list.map(n => n.id)])
      const fresh = list.filter(
        n => (known ? !known.has(n.id) : false) && n.createdAt.getTime() >= since - 60_000
      )
      if (fresh.length > MOST) {
        send(shell, NOTIFY_CALL, {
          id: 'many',
          title: `${fresh.length} new notifications`,
          path: LIST,
        } satisfies NotifyArgs)
        return
      }
      for (const notification of fresh) {
        const { id, title, body } = notification
        send(shell, NOTIFY_CALL, {
          id,
          title: title.slice(0, 200),
          ...(body && { body: body.slice(0, 500) }),
          path: pageFor(notification, links),
        } satisfies NotifyArgs)
      }
    },
    count(next: number) {
      if (next === count) return
      count = next
      send(shell, 'badge', { count: next })
    },
  }
}
