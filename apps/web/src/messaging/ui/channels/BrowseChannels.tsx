import {
  EmptyState,
  PaginationControls,
  SearchInput,
  SkeletonRows,
} from '@rocketflare/kit-sdk/ui-kit'
import { CHANNEL_NAME_MAX } from '@rocketflare/shared/channels/index'
import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ChannelGroups } from '../community/ChannelGroups'
import { ChannelIcon } from './ChannelIcon'
import { ColumnHeader } from './ColumnHeader'
import { useBrowseChannels, useJoinChannel } from './hooks/useChannels'

export function BrowseChannels() {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const channels = useBrowseChannels(q, page)
  const join = useJoinChannel()
  const navigate = useNavigate()
  const search = useCallback((next: string) => {
    setQ(next.slice(0, CHANNEL_NAME_MAX))
    setPage(1)
  }, [])

  return (
    <>
      <ColumnHeader>
        <h1 className="text-base font-semibold">Browse channels</h1>
      </ColumnHeader>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <SearchInput
          value={q}
          onChange={search}
          placeholder="Search channels…"
          aria-label="Search channels"
          className="max-w-md"
        />
        {channels.isPending ? (
          <SkeletonRows />
        ) : channels.isError ? (
          <p role="alert" className="text-sm">
            {channels.error.message}
          </p>
        ) : channels.data.items.length === 0 ? (
          <EmptyState
            message={q ? 'No channels match' : 'No public channels yet'}
            description={q ? 'Try another name.' : 'Create the first one.'}
          />
        ) : (
          <>
            <div className="max-w-2xl">
              <ChannelGroups items={channels.data.items}>
                {c => (
                  <li key={c.id} className="flex items-center gap-2 py-2 text-sm">
                    <ChannelIcon kind="public" pictureUrl={c.pictureUrl} community={c.community} />
                    <Link
                      to={`/channels/${c.id}`}
                      className="link-hover link min-w-0 truncate font-medium"
                    >
                      {c.name}
                    </Link>
                    <span className="flex-1 whitespace-nowrap text-muted tabular-nums">
                      {c.memberCount} {c.memberCount === 1 ? 'member' : 'members'}
                    </span>
                    {c.isMember ? (
                      <span className="text-muted">Joined</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm pointer-coarse:min-h-11"
                        aria-label={`Join ${c.name}`}
                        disabled={join.isPending}
                        onClick={() =>
                          join.mutate(c.id, { onSuccess: () => navigate(`/channels/${c.id}`) })
                        }
                      >
                        Join
                      </button>
                    )}
                  </li>
                )}
              </ChannelGroups>
            </div>
            <PaginationControls pagination={channels.data.pagination} onPageChange={setPage} />
          </>
        )}
      </div>
    </>
  )
}
