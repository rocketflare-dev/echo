/** On the Agents page, for owners and admins: what ran by itself, and which chats wait to be read. */

import { ClockIcon } from '@heroicons/react/24/outline'
import {
  api,
  EmptyState,
  formatDateTime,
  formatDuration,
  PaginationControls,
  SectionPanel,
  SkeletonRows,
  timeAgo,
} from '@rocketflare/kit-sdk/ui-kit'
import {
  backgroundWorkSchema,
  jobLabel,
  type ReadNow,
  type BackgroundWork as Work,
} from '@rocketflare/shared/background-work/index'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { backgroundKeys } from '../query-keys'

const REFRESH_MS = 5000
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function Waiting({ waiting }: { waiting: Work['waiting'] }) {
  const client = useQueryClient()
  const read = useMutation({
    mutationFn: (chat: ReadNow) => api.post('/api/messaging/background-work/read-now', chat),
    onSuccess: () => client.invalidateQueries({ queryKey: backgroundKeys.all }),
  })
  if (!waiting.length) return null
  return (
    <ul aria-label="Waiting to be read" className="border-base-300 border-b px-5 py-3 text-sm">
      {waiting.map(one => (
        <li key={one.id} className="flex flex-wrap items-center gap-x-2 py-0.5">
          <Link
            to={`/channels/${one.channelId}${one.thread ? `?thread=${one.id}` : ''}`}
            className="font-medium text-link underline-offset-2 hover:underline"
          >
            {one.thread ? `Thread in #${one.channelName}` : `#${one.channelName}`}
          </Link>
          <span className="text-secondary">
            {count(one.unread, 'message')} to read{' '}
            {one.readAt.getTime() > Date.now()
              ? `at ${time.format(one.readAt)}, if nobody speaks before then`
              : 'any moment now'}
          </span>
          <button
            type="button"
            className="btn btn-xs"
            disabled={read.isPending}
            aria-label={`Read ${one.thread ? 'the thread in ' : ''}#${one.channelName} now`}
            onClick={() =>
              read.mutate({ channelId: one.channelId, rootId: one.thread ? one.id : null })
            }
          >
            Read now
          </button>
        </li>
      ))}
      {read.isError && (
        <li role="alert" className="text-error">
          {read.error.message}
        </li>
      )}
    </ul>
  )
}

export default function BackgroundWork() {
  const [page, setPage] = useState(1)
  const { data, error, isFetching } = useQuery({
    queryKey: backgroundKeys.list(page),
    queryFn: () =>
      api.get(`/api/messaging/background-work?page=${page}`, { schema: backgroundWorkSchema }),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  })
  return (
    <SectionPanel
      flush
      title="Background work"
      description="What Echo does by itself, such as reading public chats for facts. The last two weeks."
    >
      {error && !data ? (
        <p role="alert" className="p-4 text-error text-sm">
          {error.message}
        </p>
      ) : !data ? (
        <div className="p-4">
          <SkeletonRows rows={4} />
        </div>
      ) : (
        <>
          <Waiting waiting={data.waiting} />
          {data.items.length === 0 ? (
            <EmptyState icon={ClockIcon} size="sm" message="Nothing has run yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table" aria-label="Background work">
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>About</th>
                    <th>Result</th>
                    <th>Started</th>
                    <th className="text-right">Took</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map(one => (
                    <tr key={one.id}>
                      <td title={one.type}>{jobLabel(one.type)}</td>
                      <td className={one.about ? '' : 'text-muted'}>{one.about ?? 'Private'}</td>
                      <td className={one.failed ? 'text-error' : 'text-secondary'}>
                        {one.failed
                          ? 'Failed'
                          : one.facts === null
                            ? 'Done'
                            : one.facts === 0
                              ? 'No facts'
                              : count(one.facts, 'fact')}
                      </td>
                      <td className="whitespace-nowrap" title={formatDateTime(one.startedAt)}>
                        {timeAgo(one.startedAt)}
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums">
                        {formatDuration(one.durationMs)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <PaginationControls
            pagination={data.pagination}
            onPageChange={setPage}
            isLoading={isFetching}
            className="p-4"
          />
        </>
      )}
    </SectionPanel>
  )
}
