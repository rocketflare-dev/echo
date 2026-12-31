/** The person's list of channels, as the phone holds it. Pure. */
import type { Channel, ChannelListResponse } from '@rocketflare/shared/channels/index'
import type { QueryCache } from '@rocketflare/shared/messaging/cache'
import { channelKeys, messageKeys } from '@rocketflare/shared/messaging/query-keys'
import type { HeldChannel } from '../conversation/feed'

const LIST = channelKeys.list()
/** `savedAt`: from the phone, and not from the server. */
export interface HeldList {
  data: ChannelListResponse
  savedAt: Date | null
}

/** Changes one conversation wherever it is held. `false`: it is held nowhere. */
export function changeChannel(
  queries: QueryCache,
  id: string,
  change: (channel: Channel) => Channel
): boolean {
  const list = queries.getQueryData<HeldList>(LIST)
  const listed = list?.data.items.some(channel => channel.id === id) ?? false
  if (list && listed) {
    const items = list.data.items.map(channel => (channel.id === id ? change(channel) : channel))
    queries.setQueryData<HeldList>(LIST, { ...list, data: { items } })
  }
  const open = queries.getQueryData<HeldChannel>(channelKeys.detail(id))
  if (open?.channel)
    queries.setQueryData<HeldChannel>(channelKeys.detail(id), {
      ...open,
      channel: change(open.channel),
    })
  // The conversation with Echo is never in the list.
  return listed || Boolean(open?.channel?.withEcho)
}

/** The server says a conversation is not there for this person: out of the list at once. */
export function dropFromList(queries: QueryCache, id: string) {
  queries.setQueryData<HeldList>(
    LIST,
    list => list && { ...list, data: { items: list.data.items.filter(one => one.id !== id) } }
  )
}

/** The person was taken out of a conversation: nothing the phone holds of it stays, open or not. */
export function dropConversation(
  queries: QueryCache & { removeQueries(filters: { queryKey: readonly unknown[] }): void },
  id: string
) {
  queries.setQueryData<HeldChannel>(
    channelKeys.detail(id),
    held => held && { channel: null, savedAt: null }
  )
  queries.removeQueries({ queryKey: messageKeys.pages(id) })
  queries.removeQueries({ queryKey: messageKeys.changes(id) })
  dropFromList(queries, id)
}
