/** The Channels, Community and Direct messages sections of the navigation panel (`ui/shell/EchoPanel.tsx`). */
import {
  BellSlashIcon,
  ChevronDownIcon,
  MagnifyingGlassIcon,
  PencilSquareIcon,
  PlusIcon,
} from '@heroicons/react/24/outline'
import { SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { type ComponentType, useEffect, useId, useState } from 'react'
import { Link, useMatch } from 'react-router'
import { GuestBadge } from '../guests/GuestBadge'
import { useIsGuest } from '../guests/useIsGuest'
import { PersonDot, StatusEmoji } from '../presence/Presence'
import { recall, remember } from '../remember'
import { ChannelIcon } from './ChannelIcon'
import { useChannelList } from './hooks/useChannels'
import { isUnread, useUnreadFirst } from './hooks/useUnreadFirst'
import { channelTitle } from './names'

interface Action {
  to: string
  label: string
  Icon: ComponentType<{ className?: string }>
}

const CHANNEL_ACTIONS: Action[] = [
  { to: '/channels?view=browse', label: 'Browse channels', Icon: MagnifyingGlassIcon },
  { to: '/channels?view=new', label: 'Create channel', Icon: PlusIcon },
]
const DIRECT_ACTIONS: Action[] = [
  { to: '/channels?view=dm', label: 'New direct message', Icon: PencilSquareIcon },
]

function Row({
  channel,
  current,
  onChoose,
}: {
  channel: Channel
  current: boolean
  onChoose?: () => void
}) {
  // Muted looks muted: dimmed, never bold or dotted. A mention still shows its count.
  const muted = channel.notify === 'muted'
  const unread = channel.unread && !muted
  // One other person: whether they are active stands where the icon would.
  const only = channel.kind === 'dm' && channel.people.length === 1 ? channel.people[0] : undefined
  return (
    <li>
      <Link
        to={`/channels/${channel.id}`}
        onClick={onChoose}
        aria-current={current ? 'page' : undefined}
        data-unread={unread ? '' : undefined}
        data-muted={muted ? '' : undefined}
        className={`channel-row flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-sm pointer-coarse:min-h-11 ${
          unread ? 'font-semibold' : ''
        }`}
      >
        {only ? (
          <span className="flex h-4 w-4 shrink-0 items-center justify-center">
            <PersonDot userId={only.id} />
          </span>
        ) : (
          <ChannelIcon
            kind={channel.kind}
            pictureUrl={channel.pictureUrl}
            community={channel.community}
          />
        )}
        <span className="min-w-0 flex-1 truncate">
          {channelTitle(channel)}
          {only && <StatusEmoji userId={only.id} className="ml-1" />}
        </span>
        {channel.kind === 'dm' && channel.people.some(p => channel.guestIds?.includes(p.id)) && (
          <GuestBadge />
        )}
        {muted && (
          <span role="img" aria-label="Muted" className="shrink-0">
            <BellSlashIcon aria-hidden="true" className="h-4 w-4 text-muted" />
          </span>
        )}
        {channel.unreadMentions > 0 && (
          <span className="badge badge-primary badge-sm shrink-0 tabular-nums">
            {channel.unreadMentions}{' '}
            <span className="sr-only">
              unread {channel.unreadMentions === 1 ? 'mention' : 'mentions'}
            </span>
          </span>
        )}
        {/* Weight, a dot and a word: never colour alone. */}
        {unread && (
          <>
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-primary" />
            <span className="sr-only">, unread</span>
          </>
        )}
      </Link>
    </li>
  )
}

function Section({
  id,
  title,
  channels,
  currentId,
  empty,
  actions,
  onChoose,
}: {
  id: string
  title: string
  channels: Channel[]
  currentId?: string
  empty: string
  actions: Action[]
  onChoose?: () => void
}) {
  const listId = useId()
  const key = `echo.folded.${id}`
  const [folded, setFolded] = useState(() => recall(key) === 'true')
  const toggle = () => {
    setFolded(!folded)
    remember(key, String(!folded))
  }
  const unread = channels.filter(isUnread).length

  return (
    <section aria-label={title}>
      <div className="flex items-center">
        <h2 className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={!folded}
            aria-controls={listId}
            onClick={toggle}
            data-unread={folded && unread > 0 ? '' : undefined}
            className="channel-row flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm font-medium pointer-coarse:min-h-11"
          >
            <ChevronDownIcon
              aria-hidden="true"
              className={`h-4 w-4 shrink-0 motion-safe:transition-transform ${folded ? '-rotate-90' : ''}`}
            />
            <span className="truncate">{title}</span>
            {/* Folded away, what is unread is still said. */}
            {folded && unread > 0 && (
              <span className="badge badge-primary badge-sm shrink-0 tabular-nums">
                {unread} <span className="sr-only">unread</span>
              </span>
            )}
          </button>
        </h2>
        {actions.map(({ to, label, Icon }) => (
          <Link
            key={to}
            to={to}
            onClick={onChoose}
            aria-label={label}
            title={label}
            className="btn btn-ghost btn-sm btn-square shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            <Icon aria-hidden="true" className="h-4 w-4" />
          </Link>
        ))}
      </div>
      <div id={listId} hidden={folded}>
        {channels.length === 0 ? (
          <p className="px-2 py-1 text-sm text-muted">{empty}</p>
        ) : (
          <ul>
            {channels.map(c => (
              <Row key={c.id} channel={c} current={c.id === currentId} onChoose={onChoose} />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

/** Whether the pointer is choosing in the list. Typing says it is only resting there. */
function usePointerOver() {
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (!over) return
    const away = () => setOver(false)
    window.addEventListener('keydown', away)
    return () => window.removeEventListener('keydown', away)
  }, [over])
  return { over, onPointerMove: () => setOver(true), onPointerLeave: () => setOver(false) }
}

export function ChannelList({
  hold = false,
  onChoose,
}: {
  /** Keep the order as it is, whatever arrives. */
  hold?: boolean
  /** Something was chosen, also where the path stays the same. */
  onChoose?: () => void
}) {
  const currentId = useMatch('/channels/:channelId/*')?.params.channelId
  const list = useChannelList()
  const guest = useIsGuest()
  const { over, ...pointer } = usePointerOver()
  const sorted = useUnreadFirst(list.data?.items ?? [], currentId, hold || over)
  const { directs } = sorted
  const channels = sorted.channels.filter(c => !c.community)
  const community = sorted.channels.filter(c => c.community)
  // A guest is shown what they have something in. Only a channel of ours lets them write to someone.
  const showChannels = !guest || channels.length > 0 || community.length === 0
  const showDirects = !guest || directs.length > 0 || channels.length > 0

  return (
    <div role="group" aria-label="Your conversations" className="space-y-4" {...pointer}>
      {list.isPending ? (
        <SkeletonRows />
      ) : list.isError && !list.data ? (
        <div role="alert" className="space-y-2 px-2 text-sm">
          <p>{list.error.message}</p>
          <button type="button" className="btn btn-sm" onClick={() => list.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {showChannels && (
            <Section
              id="channels"
              title="Channels"
              channels={channels}
              currentId={currentId}
              empty={guest ? 'You are not in any channel now.' : 'No channels yet.'}
              // A guest cannot browse or create one.
              actions={guest ? [] : CHANNEL_ACTIONS}
              onChoose={onChoose}
            />
          )}
          {community.length > 0 && (
            <Section
              id="community"
              title="Community"
              channels={community}
              currentId={currentId}
              empty=""
              actions={[]}
              onChoose={onChoose}
            />
          )}
          {showDirects && (
            <Section
              id="directs"
              title="Direct messages"
              channels={directs}
              currentId={currentId}
              empty="No direct messages yet."
              actions={DIRECT_ACTIONS}
              onChoose={onChoose}
            />
          )}
        </>
      )}
    </div>
  )
}
