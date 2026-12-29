import type { Channel } from '@rocketflare/shared/channels/index'
import type { Named } from '@rocketflare/shared/mentions/draft'
import { saysOutside } from '@rocketflare/shared/mentions/options'
import { useAddMembers } from '../channels/hooks/useChannels'
import { useIsGuest } from '../guests/useIsGuest'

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
  const guest = useIsGuest()
  if (people.length === 0) return null
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 px-3 py-1 text-sm">
      <p>{saysOutside(people)}</p>
      {!guest && channel.kind !== 'dm' && channel.isMember && (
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
