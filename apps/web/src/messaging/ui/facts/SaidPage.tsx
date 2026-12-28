/** `/said/:factId`: from a fact kept from chat, on to the message that said it. */
import { SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import { messageHref } from '@rocketflare/shared/search/index'
import { Navigate, useParams } from 'react-router'
import { NotThere } from '../channels/NotThere'
import { useWhereSaid } from './useChatFacts'

export default function SaidPage() {
  const { factId = '' } = useParams()
  const said = useWhereSaid(factId)
  if (said.data) return <Navigate to={messageHref(said.data)} replace />
  if (said.data === null) return <NotThere />
  if (said.isError)
    return (
      <div role="alert" className="space-y-2 p-4 text-sm">
        <p>{said.error.message}</p>
        <button
          type="button"
          className="btn btn-sm pointer-coarse:min-h-11"
          onClick={() => said.refetch()}
        >
          Try again
        </button>
      </div>
    )
  return <SkeletonRows rows={3} className="p-4" />
}
