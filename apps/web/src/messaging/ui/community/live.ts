import { MESSAGING_COMMUNITY_ENTITY } from '@rocketflare/shared/community/index'
import type { QueryClient } from '@tanstack/react-query'
import { channelKeys } from '../query-keys'

/**
 * A community channel's guests or settings changed. The channels say whether the reader may send files,
 * so they are read again too. `false`: the nudge's own queries are still read as usual.
 */
export function takeCommunity(
  event: { type: string; payload?: unknown },
  { queryClient }: { queryClient: QueryClient }
): boolean {
  if (event.type !== 'entity.changed') return false
  if ((event.payload as { entity?: unknown } | undefined)?.entity === MESSAGING_COMMUNITY_ENTITY)
    void queryClient.invalidateQueries({ queryKey: channelKeys.all })
  return false
}
