/** Settings → who joins this workspace without waiting for approval. Owners and admins. */
import { ConfirmModal, SectionPanel, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import { useState } from 'react'
import { useStopAutoJoin, useWorkspaceDomain } from '../hooks/useWorkspaceDomain'

export default function AutoJoinSection() {
  const { data, error } = useWorkspaceDomain()
  const stop = useStopAutoJoin()
  const [confirming, setConfirming] = useState(false)
  const domain = data?.domain

  return (
    <SectionPanel title="People who join automatically">
      {error ? (
        <p role="alert" className="text-sm">
          {error.message}
        </p>
      ) : !data ? (
        <SkeletonRows rows={1} />
      ) : domain ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            Anyone who signs in with a <strong>{domain}</strong> address joins this workspace
            without waiting.
          </p>
          <button
            type="button"
            className="btn btn-sm pointer-coarse:min-h-11"
            onClick={() => setConfirming(true)}
          >
            Stop
          </button>
        </div>
      ) : (
        <p className="text-sm text-secondary">
          Nobody joins this workspace automatically: new people wait for approval.
        </p>
      )}
      <ConfirmModal
        isOpen={confirming}
        title={`Stop ${domain ?? 'these'} people joining automatically?`}
        message="Nobody loses access. New colleagues will wait for approval."
        confirmText="Stop"
        confirmButtonClass="btn-error"
        isLoading={stop.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => stop.mutate(undefined, { onSettled: () => setConfirming(false) })}
      />
    </SectionPanel>
  )
}
