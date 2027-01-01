/**
 * The flings a message links to, as this reader may see them (`@rocketflare/shared/fling`). One they cannot open, or that
 * is not there, stays the plain link it is.
 */
import { XMarkIcon } from '@heroicons/react/24/outline'
import { timeAgo } from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import {
  FLING_ID,
  type FlingCard,
  flingHref,
  flingThumbnailUrl,
  mayBeFling,
} from '@rocketflare/shared/fling/index'
import { useQueries } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { FlingMark } from '../FlingMark'
import { FLING_GUARD, FLINGS_PATH } from '../guard'
import { flingKeys } from '../query-keys'
import { useFling } from '../useFling'
import { useOfferAway } from './away'
import { loadCard } from './load'

/** Under one message. */
const MOST = 3
const KEPT_MS = 5 * 60 * 1000
/** The same with its picture, without one and while it loads, so that messages stay where they are. */
const BOX = 'surface-inset relative flex h-20 w-full max-w-md overflow-hidden rounded-lg'

/** An app's card says itself what it is about. */
export function FlingCards({ links, card }: { links: readonly string[]; card?: object }) {
  return card ? null : <Linked links={links} />
}

function Linked({ links }: { links: readonly string[] }) {
  const may = useNavGuard()([{ domain: FLING_ID }, FLING_GUARD])
  const { data: fling } = useFling(may)
  if (!may || !fling || fling.state === 'off') return null
  const flings = links.filter(link => mayBeFling(link, fling)).slice(0, MOST)
  if (!flings.length) return null
  if (fling.state !== 'connected') return <ConnectLine again={fling.state === 'reconnect'} />
  return fling.can.list ? <Cards links={flings} /> : null
}

function Cards({ links }: { links: readonly string[] }) {
  const found = useQueries({
    queries: links.map(link => ({
      queryKey: flingKeys.card(link),
      queryFn: () => loadCard(link),
      staleTime: KEPT_MS,
      retry: false,
    })),
  })
  const shown = found.flatMap(({ data, isPending }, i) =>
    data || isPending ? [{ link: links[i] as string, card: data ?? null }] : []
  )
  if (!shown.length) return null
  return (
    <ul className="space-y-1 pt-1 pl-9">
      {shown.map(({ link, card }) => (
        <li key={link}>
          {card ? (
            <Card card={card} />
          ) : (
            <div className={`${BOX} skeleton`} role="status" aria-label="Loading a preview" />
          )}
        </li>
      ))}
    </ul>
  )
}

function Card({ card }: { card: FlingCard }) {
  const { name, title, path, review, publishedAt, publishedBy } = card
  return (
    <div className={BOX}>
      <Picture card={card} />
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-3 text-sm">
        <Link
          to={flingHref(name, { path, review })}
          className="truncate font-semibold after:absolute after:inset-0 after:rounded-lg hover:text-link hover:underline"
        >
          {title || name}
        </Link>
        <p className="truncate text-muted text-xs">
          Fling · {name}
          {review && ' · Review'}
        </p>
        <p className="truncate text-muted text-xs">
          Published {timeAgo(publishedAt)}
          {publishedBy && ` by ${publishedBy}`}
        </p>
      </div>
    </div>
  )
}

function Picture({ card: { name, thumbnailAt } }: { card: FlingCard }) {
  const [gone, setGone] = useState(false)
  return (
    <div className="flex aspect-[8/5] h-full shrink-0 items-center justify-center border-[color:var(--border-subtle)] border-r text-muted">
      {thumbnailAt && !gone ? (
        <img
          src={flingThumbnailUrl(name, thumbnailAt)}
          alt=""
          width={128}
          height={80}
          loading="lazy"
          className="h-full w-full object-cover object-top"
          onError={() => setGone(true)}
        />
      ) : (
        <FlingMark className="size-8 opacity-60" />
      )}
    </div>
  )
}

/** For someone whose workspace has Fling and who has not connected theirs, until they put it away. */
function ConnectLine({ again }: { again: boolean }) {
  const [away, putAway] = useOfferAway()
  if (away) return null
  return (
    <p className="flex items-center gap-1 pl-9 text-muted text-xs">
      <Link to={FLINGS_PATH} className="text-link hover:underline">
        {again ? 'Reconnect Fling' : 'Connect Fling'}
      </Link>
      to see previews of flings here
      <button
        type="button"
        className="btn btn-ghost btn-xs btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        aria-label="Do not offer this again"
        title="Do not offer this again"
        onClick={putAway}
      >
        <XMarkIcon className="size-3.5" />
      </button>
    </p>
  )
}
