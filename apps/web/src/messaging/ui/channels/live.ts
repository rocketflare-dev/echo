/**
 * A message arriving, or the reader getting further on another tab, moves one number in the channel list.
 * The nudge says which (`ChannelHint`), so the list is changed here and not asked for: with hundreds of people
 * online, that request is most of what a message costs.
 */

import type { Channel, ChannelListResponse } from '@rocketflare/shared/channels/index'
import { withArrived } from '@rocketflare/shared/channels/unread'
import { channelHintSchema, MESSAGING_CHANNELS_ENTITY } from '@rocketflare/shared/messaging/index'
import { removedFrom } from '@rocketflare/shared/messaging/live'
import type { QueryClient } from '@tanstack/react-query'
import { channelKeys, mentionKeys } from '../query-keys'
import { dropChannelContents } from './hooks/useChannels'
import { noteRead } from './read'

/**
 * The reader was taken out of a channel they may not read from outside: its page closes and its messages go, without
 * waiting for an answer. Never `true`: the lists are read again too.
 */
export function takeRemoval(
  event: { type: string; payload?: unknown },
  { queryClient }: { queryClient: QueryClient }
): boolean {
  const id = removedFrom(event)
  if (!id) return false
  queryClient.setQueryData<Channel | null>(channelKeys.detail(id), held =>
    held === undefined ? undefined : null
  )
  dropChannelContents(queryClient, id)
  // Mentions quote messages of every channel.
  queryClient.removeQueries({ queryKey: mentionKeys.all, type: 'inactive' })
  void queryClient.invalidateQueries({ queryKey: mentionKeys.all })
  return false
}

/** `false`: it could not be taken in, so the lists must be read again. */
export function takeChannelHint(
  event: { type: string; payload?: unknown },
  { queryClient, userId }: { queryClient: QueryClient; userId: string }
): boolean {
  if (event.type !== 'entity.changed') return false
  if ((event.payload as { entity?: unknown } | undefined)?.entity !== MESSAGING_CHANNELS_ENTITY)
    return false
  const { arrived, read } = channelHintSchema.safeParse(event.payload).data ?? {}
  const id = (arrived ?? read)?.channelId
  if (!id) return false
  // An answer on its way may be from before this, and would write over it.
  if (queryClient.isFetching({ queryKey: channelKeys.all })) return false
  const listed = queryClient
    .getQueryData<ChannelListResponse>(channelKeys.list())
    ?.items.some(channel => channel.id === id)
  const open = queryClient.getQueryData<Channel | null>(channelKeys.detail(id))
  // Not in the list yet: just joined. The conversation with Echo never is.
  if (!listed && !open?.withEcho) return false

  if (read) noteRead(queryClient, id, read.seq)
  if (arrived) {
    const own = arrived.authorId === userId
    const move = (channel: Channel) =>
      channel.id === id ? withArrived(channel, arrived.seq, own) : channel
    queryClient.setQueryData<Channel | null>(channelKeys.detail(id), held => held && move(held))
    queryClient.setQueryData<ChannelListResponse>(
      channelKeys.list(),
      list => list && { items: list.items.map(move) }
    )
  }
  return true
}
