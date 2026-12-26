import type { Channel } from '@rocketflare/shared/channels/index'
import { goesFirst, inSections, isUnread } from '@rocketflare/shared/channels/unread'
import { useState } from 'react'

export { isUnread }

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

  const { channels, directs } = inSections(items, c =>
    c.id === opened.id && opened.unread !== undefined ? opened.unread : goesFirst(c)
  )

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
