import { MagnifyingGlassIcon } from '@heroicons/react/24/outline'
import { EmptyState, timeAgo } from '@rocketflare/kit-sdk/ui-kit'
import { type FlingSite, flingHref, flingThumbnailUrl } from '@rocketflare/shared/fling/index'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { ConnectFling } from './ConnectFling'
import { CopyLink } from './CopyLink'
import { FlingMark } from './FlingMark'
import { NoAnswer } from './states'
import { useFlingSites, useSignInLost } from './useFling'

const GRID = 'grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(16rem,100%),1fr))]'
const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

function Thumbnail({ site }: { site: FlingSite }) {
  const [broken, setBroken] = useState(false)
  if (!site.thumbnailAt || broken) {
    return (
      <div className="surface-inset grid aspect-video place-items-center">
        <FlingMark className="h-10 w-10 opacity-60" />
      </div>
    )
  }
  return (
    <img
      src={flingThumbnailUrl(site.name, site.thumbnailAt)}
      alt=""
      loading="lazy"
      className="aspect-video w-full object-cover object-top"
      onError={() => setBroken(true)}
    />
  )
}

function SiteCard({ site, shared }: { site: FlingSite; shared: boolean }) {
  const { pathname, search } = useLocation()
  // So the viewer's way back returns to this tab and search.
  const state = { from: pathname + search }
  return (
    <li className="surface-panel flex min-w-0 flex-col overflow-hidden">
      <Link to={flingHref(site.name)} state={state} tabIndex={-1} aria-hidden="true">
        <Thumbnail site={site} />
      </Link>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h2 className="truncate font-semibold text-sm">{site.name}</h2>
        <p className="text-muted text-xs">
          {shared && site.owner && <span className="break-words">From {site.owner} · </span>}
          Updated {timeAgo(site.updatedAt)}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-1 pt-2">
          <Link
            to={flingHref(site.name)}
            state={state}
            className={`${BUTTON} btn-outline`}
            aria-label={`Open ${site.name}`}
          >
            Open
          </Link>
          {site.review && (
            <Link
              to={flingHref(site.name, { review: true })}
              state={state}
              className={`${BUTTON} btn-ghost`}
              aria-label={`Review ${site.name}`}
            >
              Review
            </Link>
          )}
          <CopyLink url={site.url} label={`Copy link to ${site.name}`} />
        </div>
      </div>
    </li>
  )
}

function Loading() {
  return (
    <div className={GRID} role="status" aria-label="Loading flings">
      {[0, 1, 2].map(n => (
        <div key={n} className="surface-panel space-y-2 overflow-hidden pb-3">
          <div className="skeleton aspect-video rounded-none" />
          <div className="skeleton mx-3 h-4 w-1/2" />
          <div className="skeleton mx-3 h-3 w-1/3" />
        </div>
      ))}
    </div>
  )
}

export function SiteList({ list, q }: { list: 'mine' | 'shared'; q: string }) {
  const sites = useFlingSites(list, q)
  const lost = useSignInLost(sites.error)

  if (lost) return <ConnectFling reconnect />
  if (!sites.data) {
    return sites.isError ? <NoAnswer retry={() => void sites.refetch()} /> : <Loading />
  }
  const items = sites.data.pages.flatMap(page => page.items)
  if (items.length === 0 && !sites.hasNextPage) {
    if (q) {
      return (
        <EmptyState
          icon={MagnifyingGlassIcon}
          message={`No flings match “${q}”`}
          description="Try another word."
        />
      )
    }
    return (
      <EmptyState
        icon={FlingMark}
        message={list === 'mine' ? 'No flings yet' : 'Nothing has been shared with you yet'}
        description="To publish one, ask an assistant to do it, or publish it on Fling."
      />
    )
  }
  return (
    <div className="space-y-4">
      <ul className={GRID}>
        {items.map(site => (
          <SiteCard key={site.name} site={site} shared={list === 'shared'} />
        ))}
      </ul>
      {sites.isFetchNextPageError && (
        <p role="alert" className="text-center text-sm">
          Fling did not answer. Try again in a moment.
        </p>
      )}
      {sites.hasNextPage && (
        <div className="text-center">
          <button
            type="button"
            className={`${BUTTON} btn-outline`}
            disabled={sites.isFetchingNextPage}
            onClick={() => void sites.fetchNextPage()}
          >
            Show more
          </button>
        </div>
      )}
    </div>
  )
}
