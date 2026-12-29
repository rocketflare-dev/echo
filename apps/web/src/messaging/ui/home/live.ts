/**
 * Home has its own nudge. A mention, a change of the reader's channels and a direct message change it
 * too. Invalidating asks the server only while Home is on screen. A message in a channel is not one of
 * them: what of it belongs on Home comes with one of the others.
 */
import type { ChannelListResponse } from '@rocketflare/shared/channels/index'
import {
  channelHintSchema,
  MESSAGING_CHANNELS_ENTITY,
  MESSAGING_MENTIONS_ENTITY,
} from '@rocketflare/shared/messaging/index'
import type { QueryClient } from '@tanstack/react-query'
import { channelKeys, homeKeys } from '../query-keys'

/** Never takes the event: the others still read it. */
export function noteForHome(
  event: { type: string; payload?: unknown },
  { queryClient, userId }: { queryClient: QueryClient; userId: string }
): boolean {
  if (event.type !== 'entity.changed') return false
  const entity = (event.payload as { entity?: unknown } | undefined)?.entity
  if (entity !== MESSAGING_MENTIONS_ENTITY && entity !== MESSAGING_CHANNELS_ENTITY) return false
  if (entity === MESSAGING_CHANNELS_ENTITY) {
    const arrived = channelHintSchema.safeParse(event.payload).data?.arrived
    if (arrived) {
      const dm = queryClient
        .getQueryData<ChannelListResponse>(channelKeys.list())
        ?.items.some(channel => channel.id === arrived.channelId && channel.kind === 'dm')
      if (!dm || arrived.authorId === userId) return false
    }
  }
  void queryClient.invalidateQueries({ queryKey: homeKeys.all })
  return false
}
