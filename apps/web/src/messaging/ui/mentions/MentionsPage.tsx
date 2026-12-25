import { api } from '@rocketflare/kit-sdk/ui-kit'
import { mentionListResponseSchema } from '@rocketflare/shared/mentions/index'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { mentionKeys } from '../query-keys'
import { MessageListPage } from '../threads/MessageListPage'
import { PlaceRow } from '../threads/PlaceRow'

export default function MentionsPage() {
  const [page, setPage] = useState(1)
  const mentions = useQuery({
    queryKey: mentionKeys.list(page),
    queryFn: () =>
      api.get(`/api/messaging/mentions?page=${page}`, { schema: mentionListResponseSchema }),
    placeholderData: keepPreviousData,
    refetchOnMount: 'always',
    meta: { refetchOnSocketOpen: true },
  })

  return (
    <MessageListPage
      title="Mentions"
      query={mentions}
      onPage={setPage}
      empty={{
        message: 'No mentions yet',
        description: 'Messages that mention you or @channel appear here.',
      }}
    >
      {mentions.data?.items.map(({ channel, message, viaChannel, unread }) => (
        <PlaceRow
          key={message.id}
          channel={channel}
          message={message}
          to={`/channels/${channel.id}?${new URLSearchParams({
            ...(message.rootId && { thread: message.rootId }),
            message: String(message.seq),
          })}`}
          unread={unread}
          note={viaChannel ? 'To everyone in the channel' : undefined}
        />
      ))}
    </MessageListPage>
  )
}
