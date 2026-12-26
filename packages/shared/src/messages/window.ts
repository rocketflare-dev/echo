/**
 * The messages an app holds for one channel: a run of pages, contiguous by `seq`. Pure functions
 * that fold what changed into them. A message keeps its object until it changes, so its row does
 * not redraw.
 */
import type { Channel } from '../channels/index'
import { MESSAGE_PAGE_DEFAULT, type Message, type MessagePage } from './index'

/** The query library's `InfiniteData`, by shape: this package does not depend on it. */
export interface Pages<T> {
  pages: T[]
  pageParams: unknown[]
}

export type PageParam = { before?: number; after?: number; around?: number }
export type MessageWindow = Pages<MessagePage>

/** The most pages the query keeps, and so the most messages a long channel leaves in the page. */
export const MAX_PAGES = 5
export const MAX_MESSAGES = MAX_PAGES * MESSAGE_PAGE_DEFAULT

export const messagesOf = (data: MessageWindow | undefined): Message[] =>
  data?.pages.flatMap(page => page.items) ?? []

export const holdsNewest = (data: MessageWindow | undefined): boolean =>
  data?.pages.at(-1)?.hasNewer === false

/**
 * Whether a window kept from an earlier visit can be opened at `param`: it reaches the newest
 * message, or holds the place asked for. The changes since are folded in after.
 */
export function opensAt(data: MessageWindow, param: PageParam): boolean {
  const { around } = param
  if (around === undefined) return holdsNewest(data)
  const held = messagesOf(data)
  return (held[0]?.seq ?? Infinity) <= around && around <= (held.at(-1)?.seq ?? 0)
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

/** The page before the first one held, or `undefined` when that is the start. */
export const olderThan = (first: MessagePage): PageParam | undefined =>
  first.hasOlder && first.items[0] ? { before: first.items[0].seq } : undefined

/** The page after the last one held, or `undefined` when that is the newest. */
export const newerThan = (last: MessagePage): PageParam | undefined => {
  const newest = last.items.at(-1)
  return last.hasNewer && newest ? { after: newest.seq } : undefined
}

/**
 * The `clientId` of every message here that `userId` sent. One still waiting to be sent under the same
 * id has been saved: it can arrive by the nudge before, or instead of, the answer to sending it.
 */
export const savedClientIds = (messages: readonly Message[], userId: string | undefined) =>
  new Set(messages.filter(m => m.author?.id === userId).map(m => m.clientId))

/** The `rev` to ask for changes from: the oldest among the pages, so nothing is skipped. */
export const revOf = (data: MessageWindow): number => Math.min(...data.pages.map(page => page.rev))

/** A page fetch writes over merges made while it was out: the changes must be asked for again. */
export const pagesDisagree = (data: MessageWindow): boolean =>
  new Set(data.pages.map(page => page.rev)).size > 1

/**
 * Put sent, edited and deleted messages into the window. A message that belongs outside it (older
 * history, or newer while the newest page is not loaded) is left for its page to bring.
 * A full window drops its oldest for a reader at the bottom. Someone reading further up loses
 * nothing: the window stops growing and says there is more below.
 */
export function mergeMessages<T extends MessagePage>(
  data: Pages<T>,
  incoming: readonly Message[],
  { atBottom }: { atBottom: boolean }
): Pages<T> {
  const pages = data.pages.slice()
  const pageParams = data.pageParams.slice()
  let changed = false
  let count = pages.reduce((sum, page) => sum + page.items.length, 0)

  const put = (index: number, patch: Partial<MessagePage>) => {
    pages[index] = { ...(pages[index] as T), ...patch }
    changed = true
  }

  for (const message of [...incoming].sort((a, b) => a.seq - b.seq)) {
    const at = pages.findIndex(page => page.items.some(item => item.id === message.id))
    if (at >= 0) {
      const items = (pages[at] as MessagePage).items
      const old = items.find(item => item.id === message.id) as Message
      if (message.rev > old.rev)
        put(at, { items: items.map(item => (item === old ? message : item)) })
      continue
    }
    const first = pages.find(page => page.items.length)?.items[0]
    const last = pages
      .filter(page => page.items.length)
      .at(-1)
      ?.items.at(-1)
    const newest = pages.at(-1)?.hasNewer === false
    const isNewer = !last || message.seq > last.seq
    if (isNewer && !newest) continue
    if (first && message.seq < first.seq && pages[0]?.hasOlder) continue
    if (isNewer && count >= MAX_MESSAGES && !atBottom) {
      put(pages.length - 1, { hasNewer: true })
      continue
    }
    // The last page that starts at or before it.
    let target = pages.filter(page => (page.items[0]?.seq ?? Infinity) <= message.seq).length - 1
    if (target < 0) target = isNewer ? pages.length - 1 : 0
    const items = [...(pages[target] as MessagePage).items, message].sort((a, b) => a.seq - b.seq)
    put(target, { items })
    count++
  }

  while (atBottom && changed && count > MAX_MESSAGES && pages.length) {
    const oldest = pages[0] as MessagePage
    const excess = count - MAX_MESSAGES
    if (pages.length > 1 && oldest.items.length <= excess) {
      pages.shift()
      pageParams.shift()
      count -= oldest.items.length
      put(0, { hasOlder: true })
    } else {
      put(0, { items: oldest.items.slice(excess), hasOlder: true })
      count -= excess
    }
  }

  return changed ? { pages, pageParams } : data
}

/** The pages asked from `since` are now up to date with `rev`. */
export function raiseRev<T extends MessagePage>(
  data: Pages<T>,
  since: number,
  rev: number
): Pages<T> {
  if (!data.pages.some(page => page.rev >= since && page.rev < rev)) return data
  return {
    ...data,
    pages: data.pages.map(page => (page.rev >= since && page.rev < rev ? { ...page, rev } : page)),
  }
}
