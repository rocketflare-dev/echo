/**
 * A message arriving, or the reader getting further on another tab, moves one number in the channel list.
 * The nudge says which (`ChannelHint`), so the list is changed here and not asked for: with hundreds of people
 * online, that request is most of what a message costs.
 */

import type { Channel, ChannelListResponse } from '@rocketflare/shared/channels/index'
import { channelHintSchema, MESSAGING_CHANNELS_ENTITY } from '@rocketflare/shared/messaging/index'
import type { QueryClient } from '@tanstack/react-query'
import { channelKeys } from '../query-keys'
import { noteRead } from './read'

const withLastSeq = (channel: Channel, seq: number, own: boolean): Channel => {
  const lastSeq = Math.max(channel.lastSeq, seq)
  // Sending reads the channel up to one's own message.
  const lastReadSeq = own ? Math.max(channel.lastReadSeq, seq) : channel.lastReadSeq
  return { ...channel, lastSeq, lastReadSeq, unread: channel.isMember && lastSeq > lastReadSeq }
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
      channel.id === id ? withLastSeq(channel, arrived.seq, own) : channel
    queryClient.setQueryData<Channel | null>(channelKeys.detail(id), held => held && move(held))
    queryClient.setQueryData<ChannelListResponse>(
      channelKeys.list(),
      list => list && { items: list.items.map(move) }
    )
  }
  return true
}
