/**
 * `/`: sends a person on, to their last conversation, or to the welcome page when they are in none.
 * Draws no page of its own, so the welcome page never flashes first, and replaces the history entry,
 * so Back leaves as it would have.
 */
import { SkeletonRows, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { Navigate } from 'react-router'
import { useChannelList } from '../channels/hooks/useChannels'
import { landingConversation, recentConversations } from '../channels/lastConversation'

export default function Landing() {
  const { tenant, user } = useAuth()
  const list = useChannelList()

  if (list.data) {
    const id = landingConversation(
      list.data.items,
      recentConversations(tenant?.id ?? '', user?.id ?? '')
    )
    return <Navigate to={id ? `/channels/${id}` : '/home'} replace />
  }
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
  return <SkeletonRows />
}
