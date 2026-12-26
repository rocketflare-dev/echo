/** Who can be named here, asked for once an `@` is typed. */
import { useMobile, useQuery, useSession } from '@rocketflare/plugin-mobile/native'
import type {
  Channel,
  ChannelMembersResponse,
  PeopleResponse,
} from '@rocketflare/shared/channels/index'
import { type MentionOption, mentionOptions } from '@rocketflare/shared/mentions/options'
import { channelKeys } from '@rocketflare/shared/messaging/query-keys'
import { membersReader, peopleReader } from '../server/read'
import { routes } from '../server/routes'

export function useMentionOptions(
  channel: Channel,
  /** What follows the `@`; `null` when there is none. */
  q: string | null,
  echo: boolean
): MentionOption[] {
  const { api } = useMobile()
  const { user } = useSession()
  const enabled = q !== null
  const members = useQuery<ChannelMembersResponse>({
    queryKey: channelKeys.members(channel.id),
    enabled,
    queryFn: async () =>
      membersReader.parse(await api.ask(routes.members, { params: { id: channel.id } })),
  })
  const people = useQuery<PeopleResponse>({
    queryKey: channelKeys.people(q ?? ''),
    enabled,
    queryFn: async () =>
      peopleReader.parse(await api.ask(routes.people, { query: { q: q || undefined } })),
    placeholderData: held => held,
  })
  if (q === null) return []
  return mentionOptions({
    q,
    me: user.id,
    channel,
    members: members.data?.items,
    people: people.data?.items,
    echo,
  })
}
