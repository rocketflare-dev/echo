/**
 * Apps as a dense list: what each posts, where, and when it last did. One service often has several, each for its own
 * kind of message, so that is what tells them apart. A row opens the app's page (`AppPage`).
 */
import { formatDateTime, timeAgo } from '@rocketflare/kit-sdk/ui-kit'
import type { App } from '@rocketflare/shared/apps/index'
import { APP_SERVICES } from '@rocketflare/shared/apps/services'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChannelIcon } from '../channels/ChannelIcon'
import { PersonAvatar } from '../people/PersonAvatar'
import { eventLabels } from './services'

/** Narrow: the name and the time on one line, the rest under them. In one channel's list, no column says where. */
const NARROW = 'grid grid-cols-[minmax(0,1fr)_auto] gap-x-3'
const COLUMNS =
  '@min-[520px]:grid-cols-[minmax(0,3fr)_minmax(0,4fr)_minmax(0,3fr)_5.5rem] @min-[520px]:gap-x-4'
const IN_CHANNEL =
  '@min-[520px]:grid-cols-[minmax(0,3fr)_minmax(0,4fr)_5.5rem] @min-[520px]:gap-x-4'
const UNDER =
  'order-last col-span-2 pl-9 @min-[520px]:order-none @min-[520px]:col-span-1 @min-[520px]:pl-0'
const HEADS = { app: 'App', posts: 'Posts', channels: 'To', last: 'Last posted' }

export const elsewhereWords = (contact: App['elsewhere'][number]['contact']) =>
  `Posts in a private channel you’re not in.${contact ? ` Ask ${contact.name ?? 'whoever added it there'} about it.` : ''}`

/** Its heading is above it where there is room, and only for a screen reader where there is not. */
const Cell = ({
  name,
  className = '',
  children,
}: {
  name: string
  className?: string
  children: ReactNode
}) => (
  <div className={`min-w-0 ${className}`}>
    <span className="sr-only">{name}: </span>
    {children}
  </div>
)

function Row({ app, to, channelId }: { app: App; to: string; channelId?: string }) {
  const mayOpen =
    app.canEdit || app.canRevoke || app.channels.some(one => one.id === channelId && one.canRemove)
  const service = app.service && APP_SERVICES[app.service].name
  return (
    <li
      aria-label={app.name}
      className={`relative items-center px-2 py-1.5 text-sm ${NARROW} ${channelId ? IN_CHANNEL : COLUMNS} ${mayOpen ? 'hover:bg-[color:var(--surface-hover)]' : ''}`}
    >
      <div className="flex min-w-0 items-center gap-2">
        <PersonAvatar
          person={{ id: app.id, name: app.name, avatarUrl: app.pictureUrl }}
          size="sm"
        />
        <div className="min-w-0">
          {mayOpen ? (
            <Link
              to={to}
              className="block break-words font-semibold after:absolute after:inset-0 pointer-coarse:py-2"
            >
              {app.name}
            </Link>
          ) : (
            <span className="break-words font-semibold">{app.name}</span>
          )}
          {service && service !== app.name && <p className="text-muted text-xs">{service}</p>}
        </div>
      </div>
      <Cell name={HEADS.posts} className={UNDER}>
        {app.service ? eventLabels(app.service, app.events).join(', ') : 'Whatever it sends'}
        {app.mayNotify && <p className="text-muted text-xs">May notify everyone</p>}
      </Cell>
      {!channelId && (
        <Cell name={HEADS.channels} className={UNDER}>
          {app.channels.map((one, i) => (
            <span key={one.id} className="mr-2 inline-flex max-w-full items-center gap-0.5">
              <ChannelIcon kind={one.kind} />
              <span className="truncate">
                {one.name}
                {i < app.channels.length - 1 && <span className="sr-only">, </span>}
              </span>
            </span>
          ))}
          {app.elsewhere.map((one, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: nothing else tells them apart
            <p key={i} className="text-xs">
              {elsewhereWords(one.contact)}
            </p>
          ))}
          {app.channels.length + app.elsewhere.length === 0 && 'No channel'}
        </Cell>
      )}
      <Cell name={HEADS.last}>
        {app.lastPostedAt ? (
          <time
            dateTime={app.lastPostedAt.toISOString()}
            title={formatDateTime(app.lastPostedAt)}
            className="text-muted"
          >
            {timeAgo(app.lastPostedAt)}
          </time>
        ) : (
          <span className="text-muted">Never</span>
        )}
      </Cell>
    </li>
  )
}

export function AppList({
  apps,
  base,
  channelId,
}: {
  apps: App[]
  /** Where each app's page is, under its id. */
  base: string
  channelId?: string
}) {
  return (
    <div className="@container">
      <div
        aria-hidden="true"
        className={`hidden px-2 pb-1 text-muted text-xs @min-[520px]:grid ${channelId ? IN_CHANNEL : COLUMNS}`}
      >
        {Object.values(HEADS)
          .filter(one => !channelId || one !== HEADS.channels)
          .map(one => (
            <span key={one}>{one}</span>
          ))}
      </div>
      <ul
        aria-label="Apps"
        className="divide-y divide-[color:var(--border-subtle)] border-[color:var(--border-subtle)] border-y"
      >
        {apps.map(app => (
          <Row key={app.id} app={app} to={`${base}/${app.id}`} channelId={channelId} />
        ))}
      </ul>
    </div>
  )
}
