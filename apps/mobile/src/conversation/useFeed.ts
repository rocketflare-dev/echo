/**
 * The messages on this screen. The pages are cut by `seq` and never asked for again as a whole; the small
 * `changes` query, which the server's nudge and a new connection ask again, folds what moved into them.
 */
import {
  useInfiniteQuery,
  useLive,
  useQuery,
  useQueryClient,
} from '@rocketflare/plugin-mobile/native'
import {
  holdsNewest,
  MAX_PAGES,
  newerThan,
  olderThan,
  opensAt,
  type PageParam,
  pagesDisagree,
} from '@rocketflare/shared/messages/window'
import { pagesKey, rootOf, type ThreadWindow } from '@rocketflare/shared/messaging/cache'
import { MESSAGING_THREADS_ENTITY } from '@rocketflare/shared/messaging/index'
import { type Arrived, arrivedKey, NOTHING, openLists } from '@rocketflare/shared/messaging/live'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { type RefObject, useCallback, useEffect, useState } from 'react'
import {
  catchUp,
  catchUpThreads,
  type FeedPage,
  type FeedWindow,
  loadAt,
  readPage,
  savedAtOf,
} from './feed'
import type { Place } from './outbox'
import { useServer } from './useConversation'

/** With no live connection, how soon to ask, and how often while this is on screen. */
const LOST_MS = 2000
const ASK_MS = 10_000

/** A conversation's messages or, with a `rootId`, one thread's replies. */
export function useFeed(
  { channelId, rootId }: Place,
  openAt: PageParam,
  atBottom: RefObject<boolean>
) {
  const queries = useQueryClient()
  const server = useServer()
  const live = useLive()
  const queryKey = pagesKey(channelId, rootId)
  const [firstParam] = useState(() => {
    // What an earlier visit left does not reach where this one opens.
    const held = queries.getQueryData<FeedWindow>(queryKey)
    if (held && !opensAt(held, openAt)) queries.removeQueries({ queryKey, type: 'inactive' })
    return openAt
  })

  const pages = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }): Promise<FeedPage> => readPage(server, channelId, pageParam, rootId),
    initialPageParam: firstParam,
    getPreviousPageParam: olderThan,
    getNextPageParam: newerThan,
    maxPages: MAX_PAGES,
    // The app asks again for everything on screen when it opens. These are only ever changed by
    // `changes`, or the reader would lose their place.
    staleTime: query => (query.state.data ? 'static' : 0),
    // Keeps each message's object, so only changed rows are drawn again.
    structuralSharing: false,
  })
  const loaded = pages.data !== undefined

  useEffect(() => {
    const id = rootId ?? channelId
    openLists.set(id, atBottom)
    return () => {
      if (openLists.get(id) === atBottom) openLists.delete(id)
    }
  }, [channelId, rootId, atBottom])
  // A thread may have been read before changes its conversation has already taken in.
  useEffect(() => {
    if (rootId && loaded)
      void queries.invalidateQueries({ queryKey: messageKeys.changes(channelId) })
  }, [queries, channelId, rootId, loaded])

  const arrived = useQuery<Arrived>({
    queryKey: arrivedKey(channelId, rootId),
    queryFn: () => queries.getQueryData<Arrived>(arrivedKey(channelId, rootId)) ?? NOTHING,
    initialData: NOTHING,
    staleTime: 'static',
    gcTime: 0,
  }).data

  // One question for a conversation and its threads, asked by whichever of them are on the stack.
  const changes = useQuery({
    queryKey: messageKeys.changes(channelId),
    queryFn: () => catchUp(server, queries, channelId),
    enabled: loaded,
    // Data from the start, so a nudge during the first ask starts another instead of joining it.
    initialData: 0,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    // It is asked again soon enough.
    retry: false,
    // The conversation under a thread does the asking for both.
    refetchInterval: () => (live || (rootId && openLists.has(channelId)) ? false : ASK_MS),
  })
  // Asked when the connection comes back, and for an event about threads that this app cannot read.
  useQuery({
    queryKey: [MESSAGING_THREADS_ENTITY, channelId],
    queryFn: () => catchUpThreads(server, queries, channelId),
    enabled: loaded && !rootId,
    initialData: 0,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  })
  // The answer says whether it is only the live connection that is lost.
  useEffect(() => {
    if (live) return
    const timer = setTimeout(
      () => void queries.invalidateQueries({ queryKey: messageKeys.changes(channelId) }),
      LOST_MS
    )
    return () => clearTimeout(timer)
  }, [live, queries, channelId])

  const { fetchPreviousPage, fetchNextPage } = pages
  /** A page that came with a later `rev` than the rest: what changed between is asked for. */
  const agree = useCallback(() => {
    const held = queries.getQueryData<FeedWindow>(pagesKey(channelId, rootId))
    if (held && pagesDisagree(held))
      void queries.invalidateQueries({ queryKey: messageKeys.changes(channelId) })
  }, [queries, channelId, rootId])
  const loadOlder = useCallback(async () => {
    await fetchPreviousPage({ cancelRefetch: false })
    agree()
  }, [fetchPreviousPage, agree])
  const loadNewer = useCallback(async () => {
    await fetchNextPage({ cancelRefetch: false })
    agree()
  }, [fetchNextPage, agree])
  const jumpTo = useCallback(
    (param: PageParam) => loadAt(server, queries, channelId, param, { rootId }),
    [server, queries, channelId, rootId]
  )
  /** With no signal it is the saved one, where what is not sent shows. */
  const loadNewest = useCallback(
    () => loadAt(server, queries, channelId, {}, { orSaved: true, rootId }),
    [server, queries, channelId, rootId]
  )

  return {
    data: pages.data as FeedWindow | undefined,
    /** The thread's original, once its replies are loaded. */
    root: rootId ? rootOf(pages.data as ThreadWindow | undefined) : undefined,
    error: pages.error ?? changes.error,
    /** Nothing to show, and why. */
    failed: !loaded && pages.isError,
    changesFailed: changes.isError,
    newestLoaded: holdsNewest(pages.data),
    savedAt: savedAtOf(pages.data as FeedWindow | undefined),
    arrived,
    older: {
      more: pages.hasPreviousPage,
      loading: pages.isFetchingPreviousPage,
      failed: pages.isFetchPreviousPageError,
      load: loadOlder,
    },
    newer: {
      more: pages.hasNextPage,
      loading: pages.isFetchingNextPage,
      failed: pages.isFetchNextPageError,
      load: loadNewer,
    },
    jumpTo,
    loadNewest,
    retry: () => void pages.refetch(),
  }
}
