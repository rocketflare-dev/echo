import type { Channel } from '@rocketflare/shared/channels/index'
import { useState } from 'react'
import { channelTitle } from '../names'

/** A muted conversation's ordinary messages do not count: only a mention there does. */
export const isUnread = (channel: Channel) =>
  (channel.unread && channel.notify !== 'muted') || channel.unreadMentions > 0

/** A muted one never moves up, even for a mention: it keeps its place and shows the count. */
const goesFirst = (channel: Channel) => channel.notify !== 'muted' && isUnread(channel)

/**
 * The conversations with unread ones first (`goesFirst`): channels by name, direct messages as the server sent them.
 *
 * A row never moves under someone about to choose it:
 * - `hold` (the pointer is over the list, or the phone's drawer is open) keeps the order as it was;
 *   a conversation that arrives meanwhile goes last.
 * - The open conversation stays where it was when it was opened, although reading it makes it read.
 */
export function useUnreadFirst(items: Channel[], currentId: string | undefined, hold: boolean) {
  const [opened, setOpened] = useState<{ id?: string; unread?: boolean }>({})
  const [held, setHeld] = useState<string[] | null>(null)

  const current = items.find(c => c.id === currentId)
  if (opened.id !== currentId || (opened.unread === undefined && current))
    setOpened({ id: currentId, unread: current && goesFirst(current) })

  const first = (c: Channel) =>
    (c.id === opened.id && opened.unread !== undefined ? opened.unread : goesFirst(c)) ? 0 : 1
  const channels = items
    .filter(c => c.kind !== 'dm')
    .sort((a, b) => first(a) - first(b) || channelTitle(a).localeCompare(channelTitle(b)))
  const directs = items.filter(c => c.kind === 'dm').sort((a, b) => first(a) - first(b))

  if (hold && !held && items.length > 0) setHeld([...channels, ...directs].map(c => c.id))
  if (!hold && held) setHeld(null)
  if (hold && held) {
    const place = new Map(held.map((id, i) => [id, i]))
    const at = (c: Channel) => place.get(c.id) ?? held.length
    channels.sort((a, b) => at(a) - at(b))
    directs.sort((a, b) => at(a) - at(b))
  }
  return { channels, directs }
}
