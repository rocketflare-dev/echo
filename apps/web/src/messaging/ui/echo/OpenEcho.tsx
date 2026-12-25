/** `/ask-echo`: on to the caller's conversation with Echo, which the first visit makes. */
import { SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import { Navigate } from 'react-router'
import { NotThere } from '../channels/NotThere'
import { useEchoConversation } from './useEcho'

export default function OpenEcho() {
  const conversation = useEchoConversation()
  if (conversation.data === null && !conversation.isFetching) return <NotThere />
  if (conversation.data) return <Navigate to={`/channels/${conversation.data.id}`} replace />
  if (conversation.isError)
    return (
      <div role="alert" className="space-y-2 p-4 text-sm">
        <p>{conversation.error.message}</p>
        <button
          type="button"
          className="btn btn-sm pointer-coarse:min-h-11"
          onClick={() => conversation.refetch()}
        >
          Try again
        </button>
      </div>
    )
  return <SkeletonRows rows={3} className="p-4" />
}
