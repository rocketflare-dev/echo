/** `/flings/:name`: one fling filling the page under a slim bar (`flingHref`: `?path=`, `mode=review`). */
import { ArrowLeftIcon, ArrowPathIcon } from '@heroicons/react/24/outline'
import { ApiError, EmptyState, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import {
  type FlingCard,
  type FlingMode,
  type FlingStatus,
  flingFrameUrl,
  flingHref,
  flingNameSchema,
  flingPathSchema,
} from '@rocketflare/shared/fling/index'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { ConnectFling } from './ConnectFling'
import { CopyLink } from './CopyLink'
import { FlingFrame, Instead, OpenInFling } from './FlingFrame'
import { FLINGS_PATH } from './guard'
import { FlingGate, NoAnswer } from './states'
import { PostUpdates } from './updates/PostUpdates'
import { useFlingSite, useSignInLost } from './useFling'
import { useRememberedMode } from './useRememberedMode'

const MODES = [
  { id: 'site', label: 'Site' },
  { id: 'review', label: 'Review' },
] as const

function useBack(): string {
  const from = (useLocation().state as { from?: unknown } | null)?.from
  return typeof from === 'string' && from.startsWith(FLINGS_PATH) ? from : FLINGS_PATH
}

function Viewer({ card, status }: { card: FlingCard; status: FlingStatus }) {
  const [params] = useSearchParams()
  const { state } = useLocation()
  const navigate = useNavigate()
  const back = useBack()
  const [remembered, remember] = useRememberedMode()
  const [turn, setTurn] = useState(0)

  const asked = params.get('mode') === 'review'
  const mode: FlingMode = card.reviewUrl && (asked || remembered === 'review') ? 'review' : 'site'
  const href = mode === 'review' && card.reviewUrl ? card.reviewUrl : card.url
  const path = flingPathSchema.catch('/').parse(params.get('path') ?? '/')
  const title = card.title ?? card.name
  const src = flingFrameUrl(card.name, path, mode)

  useEffect(() => {
    if (asked && card.reviewUrl) remember('review')
  }, [asked, card.reviewUrl, remember])

  const choose = (next: FlingMode) => {
    remember(next)
    navigate(flingHref(card.name, { path, review: next === 'review' }), { replace: true, state })
  }

  return (
    <>
      <header className="column-head flex shrink-0 flex-wrap items-center gap-2 px-3 py-2">
        <Link
          to={back}
          className="btn btn-sm btn-ghost btn-square shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label="Back to Flings"
        >
          <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
        </Link>
        <h1 className="min-w-0 flex-1 basis-32 truncate font-semibold text-sm">{title}</h1>
        {status.can.open && card.reviewUrl && (
          <div role="group" aria-label="View" className="join">
            {MODES.map(one => (
              <button
                key={one.id}
                type="button"
                className={`btn btn-sm join-item pointer-coarse:min-h-11 ${
                  mode === one.id ? 'btn-active' : ''
                }`}
                aria-pressed={mode === one.id}
                onClick={() => choose(one.id)}
              >
                {one.label}
              </button>
            ))}
          </div>
        )}
        {status.can.open && (
          <button
            type="button"
            className="btn btn-sm btn-ghost btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            aria-label="Reload"
            title="Reload"
            onClick={() => setTurn(n => n + 1)}
          >
            <ArrowPathIcon aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
        {status.can.updates && <PostUpdates name={card.name} />}
        <CopyLink url={href} />
        <OpenInFling href={href} />
      </header>
      {status.can.open ? (
        <FlingFrame
          key={`${src}#${turn}`}
          src={src}
          title={title}
          address={status.address}
          href={href}
        />
      ) : (
        <Instead words="This Fling cannot show its flings inside Echo." href={href} />
      )}
    </>
  )
}

function CannotOpen() {
  const back = useBack()
  return (
    <EmptyState
      message="You can't open this fling"
      action={
        <Link to={back} className="btn btn-sm btn-outline pointer-coarse:min-h-11">
          Back to Flings
        </Link>
      }
    />
  )
}

function Site({ name, status }: { name: string; status: FlingStatus }) {
  const valid = flingNameSchema.safeParse(name).success
  const site = useFlingSite(name, valid)
  const lost = useSignInLost(site.error)

  if (lost) return <ConnectFling reconnect />
  const refused = site.error instanceof ApiError && site.error.isClientError()
  if (!valid || refused) return <CannotOpen />
  if (site.data) return <Viewer card={site.data} status={status} />
  if (site.isError) return <NoAnswer retry={() => void site.refetch()} />
  return (
    <div className="p-4">
      <SkeletonRows rows={4} />
    </div>
  )
}

export default function FlingPage() {
  const { name = '' } = useParams()
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <FlingGate>{status => <Site key={name} name={name} status={status} />}</FlingGate>
    </div>
  )
}
