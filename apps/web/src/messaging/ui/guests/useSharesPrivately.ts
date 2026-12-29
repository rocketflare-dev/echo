import { api } from '@rocketflare/kit-sdk/ui-kit'
import { channelMembersResponseSchema } from '@rocketflare/shared/channels/index'
import { useQueries } from '@tanstack/react-query'
import { useChannelList } from '../channels/hooks/useChannels'
import { channelKeys } from '../query-keys'

/**
 * Whether a guest is in an ordinary private channel with this person. Only then may they write to
 * them, or be told they are away: of someone met in a community channel alone they know nothing.
 */
export function useSharesPrivately(userId: string, enabled: boolean): boolean {
  const list = useChannelList()
  const mine = enabled
    ? (list.data?.items.filter(c => c.kind === 'private' && !c.community) ?? [])
    : []
  return useQueries({
    queries: mine.map(({ id }) => ({
      queryKey: channelKeys.members(id),
      queryFn: () =>
        api.get(`/api/messaging/channels/${id}/members`, { schema: channelMembersResponseSchema }),
    })),
    combine: results => results.some(r => r.data?.items.some(p => p.id === userId)),
  })
}
