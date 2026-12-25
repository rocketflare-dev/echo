import { formatDate } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { useChannelMembers } from './hooks/useChannels'
import { personName } from './names'

/**
 * Who made a channel and when: two private channels may share a name, and this tells them apart.
 * The name comes from the members, so it goes when the creator leaves.
 */
export function CreatedDetail({ channel }: { channel: Channel }) {
  const members = useChannelMembers(channel.id)
  if (members.isPending) return null
  const creator = members.data?.items.find(person => person.isCreator)
  const date = formatDate(channel.createdAt)
  return (
    <p className="truncate text-xs text-muted">
      {creator ? `Created by ${personName(creator)}, ${date}` : `Created ${date}`}
    </p>
  )
}
