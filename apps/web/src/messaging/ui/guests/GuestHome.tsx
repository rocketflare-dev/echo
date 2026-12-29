/** `/home` for a guest, who has no welcome: their first conversation, or that there is none. */
import { ChatBubbleLeftRightIcon } from '@heroicons/react/24/outline'
import { EmptyState, SkeletonRows, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { Navigate } from 'react-router'
import { useChannelList } from '../channels/hooks/useChannels'

export function GuestHome() {
  const { tenant } = useAuth()
  const list = useChannelList()
  if (list.isError)
    return (
      <div role="alert" className="space-y-2 text-sm">
        <p>{list.error.message}</p>
        <button
          type="button"
          className="btn btn-sm pointer-coarse:min-h-11"
          onClick={() => list.refetch()}
        >
          Try again
        </button>
      </div>
    )
  if (!list.data) return <SkeletonRows />
  // `/` chooses which.
  if (list.data.items.length > 0) return <Navigate to="/" replace />
  return (
    <EmptyState
      icon={ChatBubbleLeftRightIcon}
      message="You are not in any channel now"
      description={`To be added again, ask whoever invited you, or someone else at ${tenant?.name}.`}
    />
  )
}
