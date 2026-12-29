/** The welcome page's list: the workspace's public channels, each to join or already joined. */
import {
  EmptyState,
  PaginationControls,
  SectionPanel,
  SkeletonRows,
} from '@rocketflare/kit-sdk/ui-kit'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ChannelIcon } from '../channels/ChannelIcon'
import { useBrowseChannels, useJoinChannel } from '../channels/hooks/useChannels'
import { ChannelGroups } from '../community/ChannelGroups'

export function PublicChannels() {
  const [page, setPage] = useState(1)
  const channels = useBrowseChannels('', page)
  const join = useJoinChannel()
  const navigate = useNavigate()

  return (
    <SectionPanel title="Public channels">
      {channels.isPending ? (
        <SkeletonRows />
      ) : channels.isError ? (
        <div role="alert" className="space-y-2 text-sm">
          <p>{channels.error.message}</p>
          <button
            type="button"
            className="btn btn-sm pointer-coarse:min-h-11"
            onClick={() => channels.refetch()}
          >
            Try again
          </button>
        </div>
      ) : channels.data.items.length === 0 ? (
        <EmptyState
          message="No public channels yet"
          description="Create the first one, so people have somewhere to talk."
        />
      ) : (
        <>
          <ChannelGroups items={channels.data.items}>
            {c => (
              <li key={c.id} className="flex min-h-12 items-center gap-2 py-1 text-sm">
                <ChannelIcon kind="public" pictureUrl={c.pictureUrl} community={c.community} />
                <Link
                  to={`/channels/${c.id}`}
                  className="link-hover link min-w-0 truncate font-medium pointer-coarse:py-3"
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
                    className="btn btn-outline btn-primary btn-sm pointer-coarse:min-h-11"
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
          <PaginationControls pagination={channels.data.pagination} onPageChange={setPage} />
        </>
      )}
    </SectionPanel>
  )
}
