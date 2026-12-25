import type { Channel } from '@rocketflare/shared/channels/index'
import { useAddMembers } from '../channels/hooks/useChannels'
import type { Named } from './draft'

const names = new Intl.ListFormat('en', { type: 'conjunction' })

/** Told to the author only: whom they mentioned who has not been reached. */
export function OutsiderNotice({
  channel,
  people,
  onDone,
}: {
  channel: Channel
  people: readonly Named[]
  onDone: () => void
}) {
  const add = useAddMembers(channel.id)
  if (people.length === 0) return null
  const who = names.format(people.map(p => p.name?.trim() || 'Someone'))
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 px-3 py-1 text-sm">
      <p>
        {who} {people.length === 1 ? 'is' : 'are'} not in this channel, so this has not reached
        them.
      </p>
      {channel.kind !== 'dm' && channel.isMember && (
        <button
          type="button"
          className="btn btn-outline btn-xs pointer-coarse:min-h-11"
          disabled={add.isPending}
          onClick={() =>
            add.mutate(
              people.map(p => p.id),
              { onSuccess: onDone }
            )
          }
        >
          Add to channel
        </button>
      )}
      <button
        type="button"
        className="btn btn-ghost btn-xs pointer-coarse:min-h-11"
        onClick={onDone}
      >
        Dismiss
      </button>
    </div>
  )
}
