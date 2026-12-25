/**
 * What an open tab asks for when a nudge reaches it, as `ui/channels/hooks/useChannels.ts` and
 * `WebSocketProvider` do it. A worked model, not a browser: `tests/ui/arrivals.test.tsx`
 * holds the real one to the same answers.
 */
import type { Nudge } from './world'

export interface Tab {
  userId: string
  /** The channel it has open. */
  channelId: string
}
export interface Ask {
  userId: string
  path: string
}

export function asksOf(tab: Tab, nudges: Nudge[], since: number): Ask[] {
  const paths = new Set<string>()
  let holds = since
  for (const { to, entity, payload } of nudges) {
    if (to && !to.includes(tab.userId)) continue
    // The message itself, for the tab that has the one before it.
    const sent = (payload.arrived as { message?: { channelId: string; rev: number } } | undefined)
      ?.message
    if (sent?.channelId === tab.channelId && sent.rev === holds + 1) holds = sent.rev
    // Said in numbers: the tab moves its own list and asks for nothing.
    if (entity === 'messaging:channels' && !payload.arrived && !payload.read) {
      paths.add('/channels')
      paths.add(`/channels/${tab.channelId}`)
    }
    if (entity === `messaging:changes.${tab.channelId}` && !(Number(payload.rev) <= holds))
      paths.add(`/channels/${tab.channelId}/changes?since=${since}`)
    if (entity === 'messaging:mentions') paths.add('/mentions/unread')
  }
  return [...paths].map(path => ({ userId: tab.userId, path }))
}
