/**
 * `/`: sends a person on. To Home when something there needs them, else to their last conversation,
 * and to the welcome page at `/home` when they are in none. A guest has no Home of this kind. Draws no
 * page of its own, so nothing flashes first, and replaces the history entry, so Back leaves as it
 * would have.
 */
import { SkeletonRows, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { useEffect, useState } from 'react'
import { Navigate } from 'react-router'
import { useChannelList } from '../channels/hooks/useChannels'
import { landingConversation, recentConversations } from '../channels/lastConversation'
import { useIsGuest } from '../guests/useIsGuest'
import { useHome } from './useHome'

/** Home never keeps a person out: after this long they go to their conversation. */
export const HOME_WAIT_MS = 1500

export default function Landing() {
  const { tenant, user } = useAuth()
  const list = useChannelList()
  const guest = useIsGuest()
  const home = useHome({ enabled: !guest, retry: false })
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), HOME_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])

  if (list.data) {
    const id = landingConversation(
      list.data.items,
      recentConversations(tenant?.id ?? '', user?.id ?? '')
    )
    if (!id) return <Navigate to="/home" replace />
    // Only an answer to this visit counts, not one kept from before.
    const answered = home.isFetchedAfterMount && !home.isFetching
    if (!guest && !answered && !late) return <SkeletonRows />
    const needed = answered && !home.isError && !!home.data?.needsYou.length
    return <Navigate to={needed ? '/home' : `/channels/${id}`} replace />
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
