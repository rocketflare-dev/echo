/** The lines of the list: its messages, and between them the days and where the unread ones begin. Pure. */

import { follows, groupOf, sameDay } from '@rocketflare/shared/messages/grouping'
import type { Message } from '@rocketflare/shared/messages/index'
import { isUnknown } from '../server/read'
import type { Unsent } from './outbox'

export type Row =
  | { kind: 'day'; key: string; at: Date }
  | { kind: 'new'; key: string }
  | {
      kind: 'message'
      key: string
      message: Message
      /** Under the one before it, with no name or time of its own. */
      grouped: boolean
    }
  /** At the head of a thread: the message it began with. Its `seq` counts in the conversation, not here. */
  | { kind: 'root'; key: string; message: Message }
  | { kind: 'replies'; key: string; count: number }
  /** In a thread, where its older replies go. */
  | { kind: 'older'; key: string }
  /** The reader's own, on its way or not sent: always below the messages. */
  | { kind: 'unsent'; key: string; unsent: Unsent; grouped: boolean }

/**
 * The first message after `readTo` that somebody else wrote. In a thread the reader began (`root`), Echo's
 * reply to them is what they are waiting for, and starts nothing new.
 */
export function firstUnread(
  messages: readonly Message[],
  readTo: number | null,
  me: string,
  root?: Message
) {
  if (readTo === null) return undefined
  const answersMe = (m: Message) => m.echo !== null && m.seq === 1 && root?.author?.id === me
  return messages.find(m => m.seq > readTo && m.author?.id !== me && !answersMe(m))?.id
}

/** What a thread begins with, above its replies. */
export interface Head {
  root: Message
  hasOlder: boolean
}

export function rowsOf(
  messages: readonly Message[],
  newFrom?: string,
  waiting: readonly Unsent[] = [],
  me?: string,
  head?: Head
): Row[] {
  const rows: Row[] = []
  let previous: { authorId: string | undefined; at: Date } | undefined
  if (head) {
    const { id, createdAt: at, thread } = head.root
    rows.push({ kind: 'day', key: `day-${id}`, at })
    rows.push({ kind: 'root', key: `root-${id}`, message: head.root })
    rows.push({ kind: 'replies', key: 'replies', count: thread?.replyCount ?? 0 })
    if (head.hasOlder) rows.push({ kind: 'older', key: 'older' })
    previous = { authorId: undefined, at }
  }
  for (const message of messages) {
    const { id, createdAt: at } = message
    const by = groupOf(message)
    if (!previous || !sameDay(previous.at, at)) rows.push({ kind: 'day', key: `day-${id}`, at })
    if (id === newFrom) rows.push({ kind: 'new', key: 'new' })
    // One this app cannot show says at least who wrote it, and when.
    const grouped = id !== newFrom && !isUnknown(message) && follows(previous, by, at)
    rows.push({ kind: 'message', key: id, message, grouped })
    previous = { authorId: by, at }
  }
  for (const unsent of waiting) {
    const { clientId: key, createdAt: at } = unsent
    if (!previous || !sameDay(previous.at, at)) rows.push({ kind: 'day', key: `day-${key}`, at })
    rows.push({ kind: 'unsent', key, unsent, grouped: follows(previous, me, at) })
    previous = { authorId: me, at }
  }
  return rows
}

/** The row to open at: the linked message, else the "New" line. `-1`: the bottom. */
export function landingRow(rows: readonly Row[], target: number | undefined): number {
  const linked =
    target === undefined
      ? -1
      : rows.findIndex(row => row.kind === 'message' && row.message.seq === target)
  return linked >= 0 ? linked : rows.findIndex(row => row.kind === 'new')
}

/** The newest message among the rows on screen; 0 when there is none. */
export const newestShown = (rows: readonly Row[]) =>
  Math.max(0, ...rows.map(row => (row.kind === 'message' ? row.message.seq : 0)))
