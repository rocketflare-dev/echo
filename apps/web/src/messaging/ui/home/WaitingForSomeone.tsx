/**
 * Cards that apps marked as needing somebody, in the reader's channels. The list is the same for everyone in a channel,
 * so a line has no Done: only the app settles it.
 */
import { formatDateTime, timeAgo } from '@rocketflare/kit-sdk/ui-kit'
import type { Home, WaitingCard } from '@rocketflare/shared/home/index'
import { messageHref } from '@rocketflare/shared/search/index'
import { Link } from 'react-router'
import { AppLabel } from '../apps/AppLabel'
import { PersonAvatar } from '../people/PersonAvatar'
import { Place } from './HomeRow'
import { HomeSection } from './HomeSection'

function Row({ card }: { card: WaitingCard }) {
  const { app, source, title } = card
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 gap-y-2 py-3 sm:grid-cols-[2rem_minmax(0,1fr)_auto] sm:items-center">
      <span className="self-start">
        <PersonAvatar
          person={{ id: app.id, name: app.name, avatarUrl: app.pictureUrl }}
          size="sm"
        />
      </span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-2 text-muted text-xs">
          <span className="font-semibold text-base-content text-sm">{app.name}</span>
          <AppLabel />
          <span>
            <Place id={card.channelId} author={app.name} />
          </span>
          <time
            className="tabular-nums"
            dateTime={card.sentAt.toISOString()}
            title={formatDateTime(card.sentAt)}
          >
            {timeAgo(card.sentAt)}
          </time>
        </p>
        {/* One row where they fit. A long source is cut short before the title is. */}
        <div className="flex flex-wrap gap-x-2">
          {source && (
            <p className="max-w-full truncate font-medium text-[color:var(--text-secondary)]">
              {source}
            </p>
          )}
          <p className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{title}</p>
        </div>
      </div>
      <div className="col-start-2 sm:col-start-3">
        <Link
          to={messageHref(card)}
          aria-label={`Open ${title}`}
          className="btn btn-sm pointer-coarse:min-h-11"
        >
          Open
        </Link>
      </div>
    </li>
  )
}

export function WaitingForSomeone({
  cards: { items, more },
}: {
  cards: Home['waitingForSomeone']
}) {
  if (!items.length) return null
  return (
    <div className="space-y-2">
      <HomeSection
        id="waiting-for-someone"
        title="Waiting for someone"
        count={more ? `${items.length}+` : items.length}
        note="From apps in your channels. Everyone there has the same list, and each stays until its app says it is settled."
      >
        {items.map(card => (
          <Row key={card.messageId} card={card} />
        ))}
      </HomeSection>
      {more && (
        <p className="text-sm">
          These are the {items.length} oldest. The others come up as these are settled.
        </p>
      )}
    </div>
  )
}
