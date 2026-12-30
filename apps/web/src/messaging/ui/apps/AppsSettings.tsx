/** Settings → Apps, for owners and admins: every app, and what of each may be changed. */

import { PuzzlePieceIcon } from '@heroicons/react/24/outline'
import {
  EmptyState,
  PaginationControls,
  SectionPanel,
  SkeletonRows,
} from '@rocketflare/kit-sdk/ui-kit'
import { useState } from 'react'
import { Link } from 'react-router'
import { pageOf } from '../custom-emoji/paged'
import { AppList } from './AppList'
import { useAppList } from './useApps'

const PAGE = 20
const PAGES = '/settings/apps'
const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

export default function AppsSettings() {
  const apps = useAppList()
  const [page, setPage] = useState(1)
  const shown = pageOf(apps.data?.items ?? [], page, PAGE)

  return (
    <SectionPanel
      title="Apps"
      description="Other systems post into channels with a key of their own. They read nothing."
    >
      <div className="space-y-4">
        <Link to={`${PAGES}/new`} className={`${BUTTON} btn-primary`}>
          Add app
        </Link>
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
            <AppList apps={shown.items} base={PAGES} />
            <PaginationControls pagination={shown.pagination} onPageChange={setPage} />
          </>
        )}
      </div>
    </SectionPanel>
  )
}
