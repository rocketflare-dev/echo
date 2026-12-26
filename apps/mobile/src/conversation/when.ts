/** Times as a phone has room for them. The day is on the line above, so a message says only the time. */
import { sameDay } from '@rocketflare/shared/messages/grouping'

export const timeOf = (at: Date) =>
  at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

export function dayOf(at: Date, now = new Date()): string {
  if (sameDay(at, now)) return 'Today'
  if (sameDay(at, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)))
    return 'Yesterday'
  return at.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(at.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  })
}

/** Today a time, before that a day. */
export const shortWhen = (at: Date, now = new Date()) =>
  sameDay(at, now)
    ? timeOf(at)
    : at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
