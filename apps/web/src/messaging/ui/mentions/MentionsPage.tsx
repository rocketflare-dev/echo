import { api } from '@rocketflare/kit-sdk/ui-kit'
import { mentionListResponseSchema } from '@rocketflare/shared/mentions/index'
import { messageHref } from '@rocketflare/shared/search/index'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useBlockedIds } from '../blocking/useBlocks'
import { useChannelList } from '../channels/hooks/useChannels'
import { mentionKeys } from '../query-keys'
import { MessageListPage } from './MessageListPage'
import { PlaceRow } from './PlaceRow'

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

  const blocked = useBlockedIds()
  // The panel's own list says who is a guest where.
  const channels = useChannelList().data?.items

  return (
    <MessageListPage
      title="Mentions"
      query={{ ...mentions, isPending: mentions.isPending || blocked.loading }}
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
          to={messageHref(message)}
          unread={unread}
          blocked={blocked.ids.has(message.author?.id ?? '')}
          guest={
            !message.echo &&
            channels
              ?.find(one => one.id === channel.id)
              ?.guestIds?.includes(message.author?.id ?? '')
          }
          note={viaChannel ? 'To everyone in the channel' : undefined}
        />
      ))}
    </MessageListPage>
  )
}
