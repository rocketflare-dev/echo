/**
 * A message can be held in two places at once: the channel's pages or a thread's, and as the
 * original at the head of a thread. Whatever changes one goes through here, so they agree.
 */

import type { Message } from '../messages/index'
import { type MessageWindow, mergeMessages, type Pages, raiseRev, revOf } from '../messages/window'
import type { ThreadPage } from '../threads/index'
import { withThreadRead } from '../threads/read'
import { messageKeys } from './query-keys'

type Key = readonly unknown[]

/**
 * The part of the query library's `QueryClient` used here, by shape: each app passes its own, and this
 * package does not depend on the library.
 */
export interface QueryCache {
  getQueryData<T>(key: Key): T | undefined
  setQueryData<T>(key: Key, change: T | ((held: T | undefined) => T | undefined)): unknown
  getQueriesData<T>(filters: { queryKey: Key }): [Key, T | undefined][]
  isFetching(filters: { queryKey: Key }): number
}

export type ThreadWindow = Pages<ThreadPage>

/** Where a channel's messages are held, or a thread's. */
export const pagesKey = (channelId: string, rootId: string | null) =>
  rootId ? messageKeys.thread(channelId, rootId) : messageKeys.pages(channelId)

/** The threads of one channel that are loaded. */
export const heldThreads = (client: QueryCache, channelId: string) =>
  client
    .getQueriesData<ThreadWindow>({ queryKey: messageKeys.threads(channelId) })
    .flatMap(([key, data]) => (data ? [{ key, rootId: String(key.at(-1)), data }] : []))

/** A thread's original, the newest copy any loaded page has of it. */
export const rootOf = (data: ThreadWindow | undefined): Message | undefined =>
  data?.pages.map(page => page.root).sort((a, b) => b.rev - a.rev)[0]

/** The `rev` up to which a channel and its loaded threads have everything; `null` if it is not loaded. */
export function heldRev(client: QueryCache, channelId: string): number | null {
  const held = client.getQueryData<MessageWindow>(messageKeys.pages(channelId))
  if (!held) return null
  return Math.min(revOf(held), ...heldThreads(client, channelId).map(t => revOf(t.data)))
}

/** The channel, and these threads of it, have taken in every change from `since` to `rev`. */
export function raiseHeld(
  client: QueryCache,
  channelId: string,
  threads: readonly { key: Key }[],
  since: number,
  rev: number
) {
  client.setQueryData<MessageWindow>(
    messageKeys.pages(channelId),
    data => data && raiseRev(data, since, rev)
  )
  for (const { key } of threads)
    client.setQueryData<ThreadWindow>(key, data => data && raiseRev(data, since, rev))
}

function changeRoot(data: ThreadWindow, change: (root: Message) => Message): ThreadWindow {
  let changed = false
  const pages = data.pages.map(page => {
    const root = change(page.root)
    if (root === page.root) return page
    changed = true
    return { ...page, root }
  })
  return changed ? { ...data, pages } : data
}

/** Sent, edited and changed messages: a reply goes to its thread, never to the channel's list. */
export function foldMessages(
  client: QueryCache,
  channelId: string,
  messages: readonly Message[],
  atBottom: (rootId: string | null) => boolean
) {
  client.setQueryData<MessageWindow>(
    messageKeys.pages(channelId),
    data =>
      data &&
      mergeMessages(
        data,
        messages.filter(m => !m.rootId),
        { atBottom: atBottom(null) }
      )
  )
  for (const { key, rootId } of heldThreads(client, channelId)) {
    client.setQueryData<ThreadWindow>(key, data => {
      if (!data) return data
      const merged = mergeMessages(
        data,
        messages.filter(m => m.rootId === rootId),
        { atBottom: atBottom(rootId) }
      )
      return messages
        .filter(m => m.id === rootId)
        .reduce(
          (held, next) => changeRoot(held, root => (next.rev > root.rev ? next : root)),
          merged
        )
    })
  }
}

/** Change one message wherever it is held. `change` answers the same object to leave it be. */
export function patchMessage(
  client: QueryCache,
  channelId: string,
  id: string,
  change: (message: Message) => Message
) {
  const inPages = <T extends MessageWindow>(data: T): T => {
    let changed = false
    const pages = data.pages.map(page => {
      let touched = false
      const items = page.items.map(item => {
        if (item.id !== id) return item
        const next = change(item)
        touched ||= next !== item
        return next
      })
      changed ||= touched
      return touched ? { ...page, items } : page
    })
    return changed ? { ...data, pages } : data
  }
  client.setQueryData<MessageWindow>(messageKeys.pages(channelId), data => data && inPages(data))
  for (const { key } of heldThreads(client, channelId)) {
    client.setQueryData<ThreadWindow>(
      key,
      data => data && changeRoot(inPages(data), root => (root.id === id ? change(root) : root))
    )
  }
}

/** The reader has read this thread up to `seq`: its original says so wherever it is held. */
export const noteThreadRead = (
  client: QueryCache,
  { channelId, rootId, seq }: { channelId: string; rootId: string; seq: number }
) => patchMessage(client, channelId, rootId, root => withThreadRead(root, seq))
