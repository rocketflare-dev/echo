/** Settings → Apps, for owners and admins: every app, and what of each may be changed. */

import { PuzzlePieceIcon } from '@heroicons/react/24/outline'
import {
  EmptyState,
  PaginationControls,
  SectionPanel,
  SkeletonRows,
} from '@rocketflare/kit-sdk/ui-kit'
import type { AppKey } from '@rocketflare/shared/apps/index'
import { useState } from 'react'
import { pageOf } from '../custom-emoji/paged'
import { AppForm } from './AppForm'
import { AppRow } from './AppRow'
import { KeyPanel } from './KeyPanel'
import { useAppList } from './useApps'

const PAGE = 20
const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

export default function AppsSettings() {
  const apps = useAppList()
  const [adding, setAdding] = useState(false)
  const [made, setMade] = useState<AppKey>()
  const [page, setPage] = useState(1)
  const shown = pageOf(apps.data?.items ?? [], page, PAGE)

  return (
    <SectionPanel
      title="Apps"
      description="Other systems post into channels with a key of their own. They read nothing."
    >
      <div className="space-y-4">
        {made ? (
          <KeyPanel key={made.key.slice(-4)} made={made} onDone={() => setMade(undefined)} />
        ) : adding ? (
          <AppForm
            onCancel={() => setAdding(false)}
            onDone={key => {
              setAdding(false)
              setMade(key)
            }}
          />
        ) : (
          <button type="button" className={`${BUTTON} btn-primary`} onClick={() => setAdding(true)}>
            Add app
          </button>
        )}
        {apps.isPending ? (
          <SkeletonRows rows={3} />
        ) : !apps.data ? (
          <div role="alert" className="space-y-2 text-sm">
            <p>The apps did not load.</p>
            <button type="button" className={BUTTON} onClick={() => apps.refetch()}>
              Try again
            </button>
          </div>
        ) : apps.data.items.length === 0 ? (
          <EmptyState
            icon={PuzzlePieceIcon}
            message="No apps yet"
            description="Add one to let another system post here."
          />
        ) : (
          <>
            <ul aria-label="Apps" className="divide-y divide-[color:var(--border-subtle)]">
              {shown.items.map(app => (
                <AppRow key={app.id} app={app} onKey={setMade} />
              ))}
            </ul>
            <PaginationControls pagination={shown.pagination} onPageChange={setPage} />
          </>
        )}
      </div>
    </SectionPanel>
  )
}
