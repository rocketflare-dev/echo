/** Who was removed from a community channel, and letting one back in. */
import { formatDate } from '@rocketflare/kit-sdk/ui-kit'
import type { CommunityPeople } from '@rocketflare/shared/community/index'
import { useLetBackIn } from './useCommunity'

export function RemovedList({
  channelId,
  removed,
}: {
  channelId: string
  removed: CommunityPeople['removed']
}) {
  const letIn = useLetBackIn(channelId)
  if (removed.length === 0) return <p className="text-sm">Nobody is removed now.</p>
  return (
    <>
      <p className="text-muted text-sm">
        Someone let back in can join again from the channel's page.
      </p>
      <ul aria-label="Removed" className="divide-y divide-[color:var(--border-subtle)]">
        {removed.map(one => {
          const name = one.name ?? 'Someone with no name'
          return (
            <li key={one.userId} className="flex items-center gap-2 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate">{name}</p>
                <p className="text-muted text-xs">
                  Removed
                  {one.removedByName && ` by ${one.removedByName}`}, {formatDate(one.removedAt)}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm shrink-0 pointer-coarse:min-h-11"
                aria-label={`Let ${name} back in`}
                disabled={letIn.isPending}
                onClick={() => letIn.mutate(one.userId)}
              >
                Let back in
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}
