/**
 * One channel's messages. The pages are cut by `seq` and never refetched as a whole; the small
 * `changes` query, which the server's nudge refetches, folds what moved into them.
 */
import { ApiError, api, showToast } from '@rocketflare/kit-sdk/ui-kit'
import {
  type Message,
  messageChangesSchema,
  messagePageSchema,
  messageSchema,
} from '@rocketflare/shared/messages/index'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type RefObject, useCallback, useRef, useState } from 'react'
import { messageKeys } from '../../query-keys'
import {
  holdsNewest,
  MAX_PAGES,
  type MessageWindow,
  mergeMessages,
  messagesOf,
  type PageParam,
  raiseRev,
  revOf,
} from '../window'

export const channelUrl = (channelId: string) => `/api/messaging/channels/${channelId}`

function fetchPage(channelId: string, param: PageParam) {
  const query = new URLSearchParams(
    Object.entries(param).map(([name, value]) => [name, String(value)])
  ).toString()
  return api.get(`${channelUrl(channelId)}/messages${query ? `?${query}` : ''}`, {
    schema: messagePageSchema,
  })
}

export function useMessages(
  channelId: string,
  /** Where to open: the first unread message, or the newest page. */
  openAt: PageParam,
  atBottom: RefObject<boolean>
) {
  const client = useQueryClient()
  const [firstParam] = useState(openAt)
  /** What the latest changes brought that this tab had not seen, for the button and the reader. */
  const [arrived, setArrived] = useState<{ messages: Message[]; seq: number }>({
    messages: [],
    seq: 0,
  })
  const seenSeq = useRef(0)

  const pages = useInfiniteQuery({
    queryKey: messageKeys.pages(channelId),
    queryFn: ({ pageParam }) => fetchPage(channelId, pageParam),
    initialPageParam: firstParam,
    getPreviousPageParam: (first): PageParam | undefined =>
      first.hasOlder && first.items[0] ? { before: first.items[0].seq } : undefined,
    getNextPageParam: (last): PageParam | undefined => {
      const newest = last.items.at(-1)
      return last.hasNewer && newest ? { after: newest.seq } : undefined
    },
    maxPages: MAX_PAGES,
    // Loaded pages are only ever changed by `changes` below.
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnReconnect: false,
    refetchOnMount: false,
    // Opening a channel again loads it afresh, around where the reader now is.
    gcTime: 0,
    // Keeps each message's object through a merge, so only changed rows redraw.
    structuralSharing: false,
  })

  const loadNewest = useCallback(async () => {
    const page = await fetchPage(channelId, {})
    client.setQueryData<MessageWindow>(messageKeys.pages(channelId), {
      pages: [page],
      pageParams: [{}],
    })
    return page
  }, [client, channelId])

  if (seenSeq.current === 0) seenSeq.current = messagesOf(pages.data).at(-1)?.seq ?? 0

  const changes = useQuery({
    queryKey: messageKeys.changes(channelId),
    queryFn: async () => {
      const held = client.getQueryData<MessageWindow>(messageKeys.pages(channelId))
      if (!held) return 0
      const since = revOf(held)
      // No abort signal: an answer overtaken by the next nudge is still folded in.
      const result = await api.get(`${channelUrl(channelId)}/changes?since=${since}`, {
        schema: messageChangesSchema,
      })
      let fresh = result.items
      if (result.reset) {
        fresh = (await loadNewest()).items
      } else {
        client.setQueryData<MessageWindow>(
          messageKeys.pages(channelId),
          data =>
            data &&
            raiseRev(
              mergeMessages(data, result.items, { atBottom: atBottom.current }),
              since,
              result.rev
            )
        )
      }
      const known = Math.max(seenSeq.current, messagesOf(held).at(-1)?.seq ?? 0)
      const messages = fresh.filter(message => message.seq > known && !message.deletedAt)
      if (messages.length) {
        seenSeq.current = Math.max(...messages.map(message => message.seq))
        setArrived({ messages, seq: seenSeq.current })
      }
      return result.rev
    },
    enabled: pages.data !== undefined,
    // Nudges sent while the socket was down are lost: ask when it is back.
    meta: { refetchOnSocketOpen: true },
    // Data from the start, so a nudge during the first ask starts another instead of joining it.
    initialData: 0,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  })

  const { fetchPreviousPage, fetchNextPage } = pages
  const { refetch } = changes

  /** A page fetch writes over merges made while it was out: ask again when the pages differ. */
  const catchUp = useCallback(() => {
    const data = client.getQueryData<MessageWindow>(messageKeys.pages(channelId))
    if (data && new Set(data.pages.map(page => page.rev)).size > 1) void refetch()
  }, [client, channelId, refetch])

  const loadOlder = useCallback(async () => {
    await fetchPreviousPage({ cancelRefetch: false })
    catchUp()
  }, [fetchPreviousPage, catchUp])

  const loadNewer = useCallback(async () => {
    await fetchNextPage({ cancelRefetch: false })
    catchUp()
  }, [fetchNextPage, catchUp])

  return {
    pages,
    newestLoaded: holdsNewest(pages.data),
    changesFailed: changes.isError,
    arrived,
    loadOlder,
    loadNewer,
    loadNewest,
  }
}

/** Edit and delete answer with the message; the nudge tells everyone else. */
export function useMessageActions(channelId: string, atBottom: RefObject<boolean>) {
  const client = useQueryClient()
  const fold = (message: Message) =>
    client.setQueryData<MessageWindow>(
      messageKeys.pages(channelId),
      data => data && mergeMessages(data, [message], { atBottom: atBottom.current })
    )
  const edit = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      api.patch(
        `${channelUrl(channelId)}/messages/${id}`,
        { body },
        { schema: messageSchema, showErrorToast: false }
      ),
    onSuccess: fold,
    onError: error => {
      // Deleted while being edited: show the deletion rather than a failed edit.
      if (error instanceof ApiError && error.code === 'message_deleted')
        void client.invalidateQueries({ queryKey: messageKeys.changes(channelId) })
      else showToast(error.message, 'error')
    },
  })
  const remove = useMutation({
    mutationFn: (id: string) =>
      api.delete(`${channelUrl(channelId)}/messages/${id}`, undefined, { schema: messageSchema }),
    onSuccess: fold,
  })
  return { edit, remove }
}
