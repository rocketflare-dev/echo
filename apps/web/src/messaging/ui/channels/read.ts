import type { Channel, ChannelListResponse } from '@rocketflare/shared/channels/index'
import type { QueryClient } from '@tanstack/react-query'
import { channelKeys } from '../query-keys'

/** The reader has read up to `seq`: shown at once, here and in the list. */
export function noteRead(queryClient: QueryClient, id: string, seq: number) {
  const read = (channel: Channel): Channel =>
    channel.id !== id || seq <= channel.lastReadSeq
      ? channel
      : { ...channel, lastReadSeq: seq, unread: channel.unread && seq < channel.lastSeq }
  queryClient.setQueryData<Channel | null>(channelKeys.detail(id), held => held && read(held))
  queryClient.setQueryData<ChannelListResponse>(
    channelKeys.list(),
    list => list && { items: list.items.map(read) }
  )
}
