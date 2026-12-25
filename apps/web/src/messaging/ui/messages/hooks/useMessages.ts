/**
 * The messages of one channel, or of one thread in it. The pages are cut by `seq` and never
 * refetched as a whole; the channel's small `changes` query, which the server's nudge refetches,
 * folds what moved into them and into every loaded thread.
 */
import { ApiError, api, showToast } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import {
  type Message,
  type MessagePage,
  messageChangesSchema,
  messagePageSchema,
  messageSchema,
  sentMessageSchema,
} from '@rocketflare/shared/messages/index'
import { threadPageSchema } from '@rocketflare/shared/threads/index'
import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { type RefObject, useCallback, useEffect, useState } from 'react'
import { messageKeys } from '../../query-keys'
import { foldMessages, heldThreads, type ThreadWindow } from '../cache'
import {
  holdsNewest,
  MAX_PAGES,
  type MessageWindow,
  messagesOf,
  opensAt,
  type PageParam,
  raiseRev,
  revOf,
} from '../window'
import { keepOutsiders } from './useLocalState'

export const channelUrl = (channelId: string) => `/api/messaging/channels/${channelId}`

function fetchPage(
  channelId: string,
  rootId: string | null,
  param: PageParam
): Promise<MessagePage> {
  const query = new URLSearchParams(
    Object.entries(param).map(([name, value]) => [name, String(value)])
  ).toString()
  const path = rootId ? `/messages/${rootId}/thread` : '/messages'
  const url = `${channelUrl(channelId)}${path}${query ? `?${query}` : ''}`
  return rootId
    ? api.get(url, { schema: threadPageSchema })
    : api.get(url, { schema: messagePageSchema })
}

/** Where to open a conversation: a linked message, the first unread one, or the newest. */
export const openingAt = (
  channel: Pick<Channel, 'unread' | 'lastReadSeq'>,
  target?: number
): PageParam =>
  target !== undefined
    ? { around: target }
    : channel.unread
      ? { around: channel.lastReadSeq + 1 }
      : {}

/** The first page, asked for while the server is still saying whether the channel may be shown. */
export const loadAhead = (client: QueryClient, channelId: string, param: PageParam) =>
  client.prefetchInfiniteQuery({
    queryKey: messageKeys.pages(channelId),
    queryFn: () => fetchPage(channelId, null, param),
    initialPageParam: param,
    staleTime: Number.POSITIVE_INFINITY,
  })

/** Forget what an earlier visit left, with its threads, when it does not reach where this one opens. */
export function dropUnlessOpensAt(
  client: QueryClient,
  channelId: string,
  rootId: string | null,
  param: PageParam
) {
  const queryKey = pagesKey(channelId, rootId)
  const held = client.getQueryData<MessageWindow>(queryKey)
  if (held && !opensAt(held, param)) client.removeQueries({ queryKey, type: 'inactive' })
}

const pagesKey = (channelId: string, rootId: string | null) =>
  rootId ? messageKeys.thread(channelId, rootId) : messageKeys.pages(channelId)

/** Where the reader of each open thread is, for the merge that happens in the channel's query. */
const threadBottoms = new Map<string, RefObject<boolean>>()

interface Arrived {
  messages: Message[]
  seq: number
}
const NOTHING: Arrived = { messages: [], seq: 0 }
const arrivedKey = (channelId: string, rootId: string | null) =>
  [...messageKeys.pages(channelId), 'arrived', rootId ?? 'channel'] as const

/** Note what these changes brought that the reader of one list had not seen. */
function noteArrived(
  client: QueryClient,
  channelId: string,
  rootId: string | null,
  held: MessageWindow,
  fresh: Message[]
) {
  const key = arrivedKey(channelId, rootId)
  const before = client.getQueryData<Arrived>(key) ?? NOTHING
  const known = Math.max(before.seq, messagesOf(held).at(-1)?.seq ?? 0)
  const messages = fresh.filter(m => m.rootId === rootId && m.seq > known && !m.deletedAt)
  if (messages.length)
    client.setQueryData<Arrived>(key, { messages, seq: Math.max(...messages.map(m => m.seq)) })
}

export function useMessages(
  channelId: string,
  rootId: string | null,
  /** Where to open: the first unread message, a linked one, or the newest page. */
  openAt: PageParam,
  atBottom: RefObject<boolean>
) {
  const client = useQueryClient()
  const [firstParam] = useState(() => {
    dropUnlessOpensAt(client, channelId, rootId, openAt)
    return openAt
  })

  const pages = useInfiniteQuery({
    queryKey: pagesKey(channelId, rootId),
    queryFn: ({ pageParam }) => fetchPage(channelId, rootId, pageParam),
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
    // Kept for a while after the reader leaves (the client's own `gcTime`), so coming back shows it
    // at once and asks only for what changed.
    // Keeps each message's object through a merge, so only changed rows redraw.
    structuralSharing: false,
  })

  /** Replace what is loaded with one page: the newest, or the one around a linked message. */
  const loadAt = useCallback(
    async (param: PageParam, root: string | null = rootId) => {
      const page = await fetchPage(channelId, root, param)
      client.setQueryData<MessageWindow>(pagesKey(channelId, root), {
        pages: [page],
        pageParams: [param],
      })
      return page
    },
    [client, channelId, rootId]
  )
  const loadNewest = useCallback(() => loadAt({}), [loadAt])

  const loaded = pages.data !== undefined
  useEffect(() => {
    if (!rootId) return
    threadBottoms.set(rootId, atBottom)
    return () => {
      threadBottoms.delete(rootId)
    }
  }, [rootId, atBottom])
  // The thread may have been read before changes the channel has already taken in.
  useEffect(() => {
    if (rootId && loaded)
      void client.invalidateQueries({ queryKey: messageKeys.changes(channelId) })
  }, [client, channelId, rootId, loaded])

  const arrived = useQuery({
    queryKey: arrivedKey(channelId, rootId),
    queryFn: () => NOTHING,
    initialData: NOTHING,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  }).data

  // A thread's replies come with its channel's changes, so only the channel asks.
  const changes = useQuery({
    queryKey: rootId ? [...messageKeys.all, 'no-changes', rootId] : messageKeys.changes(channelId),
    queryFn: async () => {
      const held = client.getQueryData<MessageWindow>(messageKeys.pages(channelId))
      if (!held) return 0
      const threads = heldThreads(client, channelId)
      const since = Math.min(revOf(held), ...threads.map(t => revOf(t.data)))
      // No abort signal: an answer overtaken by the next nudge is still folded in.
      const result = await api.get(`${channelUrl(channelId)}/changes?since=${since}`, {
        schema: messageChangesSchema,
      })
      let fresh = result.items
      if (result.reset) {
        // A thread whose original is gone (Echo's conversation was cleared) is read again from
        // nothing, and its pane hears the 404.
        const reload = (root: string) =>
          loadAt({}, root).catch(async error => {
            if (!(error instanceof ApiError && error.status === 404)) throw error
            await client.resetQueries({ queryKey: messageKeys.thread(channelId, root) })
            return null
          })
        // One nobody is reading is forgotten rather than read again.
        const open = threads.filter(t =>
          client.getQueryCache().find({ queryKey: t.key })?.isActive()
        )
        for (const t of threads)
          if (!open.includes(t)) client.removeQueries({ queryKey: t.key, exact: true })
        const all = await Promise.all([loadAt({}, null), ...open.map(t => reload(t.rootId))])
        fresh = all.flatMap(page => page?.items ?? [])
      } else {
        foldMessages(client, channelId, result.items, root =>
          root ? (threadBottoms.get(root)?.current ?? true) : atBottom.current
        )
        client.setQueryData<MessageWindow>(
          messageKeys.pages(channelId),
          data => data && raiseRev(data, since, result.rev)
        )
        for (const { key } of threads)
          client.setQueryData<ThreadWindow>(key, data => data && raiseRev(data, since, result.rev))
      }
      noteArrived(client, channelId, null, held, fresh)
      for (const t of threads) noteArrived(client, channelId, t.rootId, t.data, fresh)
      return result.rev
    },
    enabled: !rootId && loaded,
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

  /** A page fetch writes over merges made while it was out: ask again when the pages differ. */
  const catchUp = useCallback(() => {
    const data = client.getQueryData<MessageWindow>(pagesKey(channelId, rootId))
    if (data && new Set(data.pages.map(page => page.rev)).size > 1)
      void client.invalidateQueries({ queryKey: messageKeys.changes(channelId) })
  }, [client, channelId, rootId])

  const loadOlder = useCallback(async () => {
    await fetchPreviousPage({ cancelRefetch: false })
    catchUp()
  }, [fetchPreviousPage, catchUp])

  const loadNewer = useCallback(async () => {
    await fetchNextPage({ cancelRefetch: false })
    catchUp()
  }, [fetchNextPage, catchUp])

  /** A thread's original, the newest copy any loaded page has of it. */
  const root = rootId
    ? (pages.data as InfiniteData<{ root: Message }> | undefined)?.pages
        .map(page => page.root)
        .sort((a, b) => b.rev - a.rev)[0]
    : undefined

  return {
    pages,
    root,
    newestLoaded: holdsNewest(pages.data),
    changesFailed: changes.isError,
    arrived,
    loadOlder,
    loadNewer,
    loadNewest,
    loadAt,
  }
}

/** Edit and delete answer with the message; the nudge tells everyone else. */
export function useMessageActions(channelId: string, atBottom: RefObject<boolean>) {
  const client = useQueryClient()
  const fold = (message: Message) =>
    foldMessages(client, channelId, [message], () => atBottom.current)
  const edit = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      api.patch(
        `${channelUrl(channelId)}/messages/${id}`,
        { body },
        { schema: sentMessageSchema, showErrorToast: false }
      ),
    onSuccess: message => {
      fold(message)
      keepOutsiders(client, channelId, message.rootId, message.notInChannel)
    },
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
