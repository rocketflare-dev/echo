import { MagnifyingGlassIcon, PencilSquareIcon, PlusIcon } from '@heroicons/react/24/outline'
import { SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { Link } from 'react-router'
import { ChannelIcon } from './ChannelIcon'
import { useChannelList } from './hooks/useChannels'
import { channelTitle } from './names'

const ACTION = 'btn btn-ghost btn-sm justify-start gap-2 pointer-coarse:min-h-11'

function Row({ channel, current }: { channel: Channel; current: boolean }) {
  return (
    <li>
      <Link
        to={`/channels/${channel.id}`}
        aria-current={current ? 'page' : undefined}
        data-unread={channel.unread ? '' : undefined}
        className={`channel-row flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-sm pointer-coarse:min-h-11 ${
          channel.unread ? 'font-semibold' : ''
        }`}
      >
        <ChannelIcon kind={channel.kind} />
        <span className="min-w-0 flex-1 truncate">{channelTitle(channel)}</span>
        {channel.unreadMentions > 0 && (
          <span className="badge badge-primary badge-sm shrink-0 tabular-nums">
            {channel.unreadMentions}{' '}
            <span className="sr-only">
              unread {channel.unreadMentions === 1 ? 'mention' : 'mentions'}
            </span>
          </span>
        )}
        {/* Weight, a dot and a word: never colour alone. */}
        {channel.unread && (
          <>
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-primary" />
            <span className="sr-only">, unread</span>
          </>
        )}
      </Link>
    </li>
  )
}

function Group({
  title,
  channels,
  currentId,
  empty,
}: {
  title: string
  channels: Channel[]
  currentId?: string
  empty: string
}) {
  return (
    <section aria-label={title}>
      <h2 className="px-2 pb-1 text-xs font-medium text-muted">{title}</h2>
      {channels.length === 0 ? (
        <p className="px-2 text-sm text-muted">{empty}</p>
      ) : (
        <ul>
          {channels.map(c => (
            <Row key={c.id} channel={c} current={c.id === currentId} />
          ))}
        </ul>
      )}
    </section>
  )
}

export function ChannelList({ currentId }: { currentId?: string }) {
  const list = useChannelList()
  const items = list.data?.items ?? []
  const channels = items
    .filter(c => c.kind !== 'dm')
    .sort((a, b) => channelTitle(a).localeCompare(channelTitle(b)))
  const directs = items.filter(c => c.kind === 'dm')

  return (
    <nav aria-label="Your conversations" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col border-b border-[color:var(--border-subtle)] p-2">
        <Link to="/channels?view=browse" className={ACTION}>
          <MagnifyingGlassIcon aria-hidden="true" className="h-4 w-4" />
          Browse channels
        </Link>
        <Link to="/channels?view=new" className={ACTION}>
          <PlusIcon aria-hidden="true" className="h-4 w-4" />
          Create channel
        </Link>
        <Link to="/channels?view=dm" className={ACTION}>
          <PencilSquareIcon aria-hidden="true" className="h-4 w-4" />
          New direct message
        </Link>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-2">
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
            <Group
              title="Channels"
              channels={channels}
              currentId={currentId}
              empty="No channels yet."
            />
            <Group
              title="Direct messages"
              channels={directs}
              currentId={currentId}
              empty="No direct messages yet."
            />
          </>
        )}
      </div>
    </nav>
  )
}
