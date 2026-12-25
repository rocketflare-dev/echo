/**
 * A message can be held in two places at once: the channel's pages or a thread's, and as the
 * original at the head of a thread. Whatever changes one goes through here, so they agree.
 */
import type { Message } from '@rocketflare/shared/messages/index'
import type { ThreadPage } from '@rocketflare/shared/threads/index'
import type { InfiniteData, QueryClient } from '@tanstack/react-query'
import { messageKeys } from '../query-keys'
import { type MessageWindow, mergeMessages } from './window'

export type ThreadWindow = InfiniteData<ThreadPage>

/** The threads of one channel that are loaded. */
export const heldThreads = (client: QueryClient, channelId: string) =>
  client
    .getQueriesData<ThreadWindow>({ queryKey: messageKeys.threads(channelId) })
    .flatMap(([key, data]) => (data ? [{ key, rootId: String(key.at(-1)), data }] : []))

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
  client: QueryClient,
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
  client: QueryClient,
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
