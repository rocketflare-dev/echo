/** The frame of both sections of switches: loading, failed, and that there is no model. */
import { SectionPanel, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import type { Noticing } from '@rocketflare/shared/signals-reading/index'
import type { ReactNode } from 'react'
import { useNoticing } from './useNoticing'

export function NoticingPanel({
  title,
  children,
}: {
  title: string
  children: (noticing: Noticing) => ReactNode
}) {
  const { data, error, refetch } = useNoticing()
  return (
    <SectionPanel title={title}>
      {data ? (
        <>
          {!data.available && (
            <p className="pb-3 text-secondary text-sm">
              There is no model to read with for Home here, so nothing is read for it, whatever
              these say.
            </p>
          )}
          {children(data)}
        </>
      ) : error ? (
        <div role="alert" className="space-y-2 text-sm">
          <p>{error.message}</p>
          <button type="button" className="btn btn-sm" onClick={() => refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <SkeletonRows rows={2} />
      )}
    </SectionPanel>
  )
}
