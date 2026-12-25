import { api } from '@rocketflare/kit-sdk/ui-kit'
import { threadListResponseSchema } from '@rocketflare/shared/threads/index'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { threadKeys } from '../query-keys'
import { MessageListPage } from './MessageListPage'
import { PlaceRow } from './PlaceRow'

export default function ThreadsPage() {
  const [page, setPage] = useState(1)
  const threads = useQuery({
    queryKey: threadKeys.list(page),
    queryFn: () =>
      api.get(`/api/messaging/threads?page=${page}`, { schema: threadListResponseSchema }),
    placeholderData: keepPreviousData,
    refetchOnMount: 'always',
    meta: { refetchOnSocketOpen: true },
  })

  return (
    <MessageListPage
      title="Threads"
      query={threads}
      onPage={setPage}
      empty={{
        message: 'No threads yet',
        description: 'Threads you write in, or are mentioned in, appear here.',
      }}
    >
      {threads.data?.items.map(({ channel, root }) => (
        <PlaceRow
          key={root.id}
          channel={channel}
          message={root}
          to={`/channels/${channel.id}?thread=${root.id}`}
          unread={root.thread?.unread ?? false}
          note={
            root.thread && (
              <span className="text-link">
                {root.thread.replyCount} {root.thread.replyCount === 1 ? 'reply' : 'replies'}
              </span>
            )
          }
        />
      ))}
    </MessageListPage>
  )
}
