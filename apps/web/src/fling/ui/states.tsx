/** What stands in the place of flings while there are none to show. */
import { ExclamationTriangleIcon, PuzzlePieceIcon } from '@heroicons/react/24/outline'
import { EmptyState, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import type { FlingStatus } from '@rocketflare/shared/fling/index'
import { type ReactNode, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ConnectFling } from './ConnectFling'
import { useFling } from './useFling'

export function NoAnswer({ retry }: { retry: () => void }) {
  return (
    <div role="alert">
      <EmptyState
        icon={ExclamationTriangleIcon}
        message="Fling did not answer"
        description="Try again in a moment."
        action={
          <button
            type="button"
            className="btn btn-sm btn-outline pointer-coarse:min-h-11"
            onClick={retry}
          >
            Try again
          </button>
        }
      />
    </div>
  )
}

/** Whether the sign-in came back with an error; what it said is then taken out of the address. */
function useSignInFailed(): boolean {
  const [params, setParams] = useSearchParams()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const error = params.has('integration_error')
    if (!error && !params.has('connected')) return
    setFailed(error)
    const next = new URLSearchParams(params)
    next.delete('integration_error')
    next.delete('connected')
    setParams(next, { replace: true })
  }, [params, setParams])
  return failed
}

/** Draws its children only for someone whose Fling is set up and connected. */
export function FlingGate({ children }: { children: (status: FlingStatus) => ReactNode }) {
  const { data, isError, refetch } = useFling()
  const failed = useSignInFailed()

  let body: ReactNode
  if (!data) {
    body = isError ? (
      <NoAnswer retry={() => void refetch()} />
    ) : (
      <div className="p-4">
        <SkeletonRows rows={4} />
      </div>
    )
  } else if (data.state === 'off') {
    body = (
      <EmptyState
        icon={PuzzlePieceIcon}
        message="Fling is not set up here"
        description="An admin adds it in Settings → Integrations."
      />
    )
  } else if (data.state !== 'connected') {
    body = <ConnectFling reconnect={data.state === 'reconnect'} />
  } else {
    body = children(data)
  }

  return (
    <>
      {failed && (
        <p role="alert" className="alert alert-warning">
          Fling did not finish connecting. Try again in a moment.
        </p>
      )}
      {body}
    </>
  )
}
