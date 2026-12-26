/**
 * The messages of one conversation: asking the server, folding what changed into the pages held, and
 * what of them is saved. The phone's own pieces come in as arguments, so all of it runs without one.
 */
import type { Channel } from '@rocketflare/shared/channels/index'
import {
  MESSAGE_PAGE_DEFAULT,
  type Message,
  type MessagePage,
} from '@rocketflare/shared/messages/index'
import {
  holdsNewest,
  MAX_PAGES,
  type MessageWindow,
  messagesOf,
  type PageParam,
  type Pages,
  revOf,
} from '@rocketflare/shared/messages/window'
import {
  foldMessages,
  heldThreads,
  noteThreadRead,
  pagesKey,
  type QueryCache,
  raiseHeld,
} from '@rocketflare/shared/messaging/cache'
import { noteArrived, openLists } from '@rocketflare/shared/messaging/live'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { z } from 'zod'
import { changesReader, channelReader, pageReader, rawOf, threadReader } from '../server/read'
import { type Address, routes, to } from '../server/routes'

/** One answer, from the server or from what was saved: `loadSaved`, by shape. */
export type Load = <T>(options: {
  name: string
  schema: z.ZodType<T>
  ask(): Promise<T>
}) => Promise<{ data: T; savedAt: Date | null }>

export interface Server {
  /** Throws an error with the server's `status`, or one without when nothing answered. */
  get(path: Address<'GET'>): Promise<unknown>
  load: Load
  /** Which build of the app this is. */
  build?: string
}

export interface Cache extends QueryCache {
  invalidateQueries(filters: { queryKey: readonly unknown[] }): Promise<unknown>
  removeQueries(filters: { queryKey: readonly unknown[]; exact?: boolean }): void
  /** Back to nothing, and asked for again by whoever shows it. */
  resetQueries(filters: { queryKey: readonly unknown[] }): Promise<unknown>
}

/** `savedAt`: from the phone, and not yet caught up with the server. `root`: a thread's original. */
export type FeedPage = MessagePage & {
  savedAt?: Date | null
  root?: Message
  /** Saved by another build, which may not have kept all that this one can read. */
  byOther?: boolean
}
export type FeedWindow = Pages<FeedPage>

/**
 * The server says this person may not open it, or that it is not there: the two look the same. An older
 * server without the route says something else.
 */
export const isGone = (error: unknown) => {
  const { status = 0, unknownRoute } = (error ?? {}) as { status?: number; unknownRoute?: boolean }
  return !unknownRoute && [403, 404].includes(status)
}

/** How many conversations are saved, the latest opened. */
export const MOST_SAVED = 20
export const savedName = (channelId: string) => `conversation-${channelId}`
export const savedSchema = z.object({
  channel: channelReader,
  page: pageReader,
  build: z.string().optional(),
})
export type SavedConversation = z.infer<typeof savedSchema>

/** `channel: null`: it is not there for this person. */
export interface HeldChannel {
  channel: Channel | null
  savedAt: Date | null
}

export async function readChannel({ get, load }: Server, channelId: string): Promise<HeldChannel> {
  try {
    const { data, savedAt } = await load({
      name: savedName(channelId),
      schema: savedSchema.transform(saved => saved.channel),
      ask: async () => channelReader.parse(await get(to(routes.channel, { id: channelId }))),
    })
    return { channel: data, savedAt }
  } catch (error) {
    if (isGone(error)) return { channel: null, savedAt: null }
    throw error
  }
}

async function askPage(
  { get }: Server,
  channelId: string,
  param: PageParam,
  rootId: string | null
): Promise<FeedPage> {
  if (!rootId) return pageReader.parse(await get(to(routes.messages, { id: channelId }, param)))
  const thread = { id: channelId, messageId: rootId }
  return threadReader.parse(await get(to(routes.thread, thread, param)))
}

/**
 * One page. Only the one a conversation opens at has a copy on the phone to fall back on: the newest,
 * wherever it was asked to open. Of a thread nothing is saved.
 */
export async function readPage(
  server: Server,
  channelId: string,
  param: PageParam,
  rootId: string | null = null
): Promise<FeedPage> {
  const ask = () => askPage(server, channelId, param, rootId)
  if (rootId || param.before !== undefined || param.after !== undefined) return ask()
  const { data, savedAt } = await server.load<FeedPage>({
    name: savedName(channelId),
    schema: savedSchema.transform(({ page, build }) =>
      build === server.build ? page : { ...page, byOther: true }
    ),
    ask,
  })
  return { ...data, savedAt }
}

/** Replace what is loaded with one page: the newest, or the one around a linked message. */
export async function loadAt(
  server: Server,
  cache: Cache,
  channelId: string,
  param: PageParam,
  /** With no answer, the newest page as it was saved will do. */
  { orSaved = false, rootId = null }: { orSaved?: boolean; rootId?: string | null } = {}
): Promise<FeedPage> {
  const page: FeedPage = await (orSaved ? readPage : askPage)(server, channelId, param, rootId)
  const key = pagesKey(channelId, rootId)
  const held = cache.getQueryData<MessageWindow>(key)
  cache.setQueryData<FeedWindow>(key, {
    pages: [page],
    pageParams: [param],
  })
  // Something came in while it was on its way, and it does not hold it.
  if (held && revOf(held) > page.rev)
    void cache.invalidateQueries({ queryKey: messageKeys.changes(channelId) })
  return page
}

/** When what is shown was saved, or null once it is the server's. */
export const savedAtOf = (data: FeedWindow | undefined): Date | null =>
  data?.pages.find(page => page.savedAt)?.savedAt ?? null

/** The newest copy held of one message: in its conversation, in a thread, or at the head of one. */
export function heldMessage(cache: QueryCache, channelId: string, id: string): Message | undefined {
  const pages = messagesOf(cache.getQueryData<FeedWindow>(messageKeys.pages(channelId)))
  const threads = heldThreads(cache, channelId).flatMap(({ data }) => [
    ...messagesOf(data),
    ...data.pages.map(page => page.root),
  ])
  return [...pages, ...threads].filter(m => m.id === id).sort((a, b) => b.rev - a.rev)[0]
}

/** Too much has happened to list, or the page is another build's: what is on screen is read again, and the rest is forgotten. */
async function readAgain(
  server: Server,
  cache: Cache,
  channelId: string,
  threads: readonly { rootId: string }[]
): Promise<Message[]> {
  const reload = (rootId: string) =>
    loadAt(server, cache, channelId, {}, { rootId }).catch(async error => {
      if (!isGone(error)) throw error
      // Its screen asks once more, and hears that it is gone.
      await cache.resetQueries({ queryKey: messageKeys.thread(channelId, rootId) })
      return null
    })
  const open = threads.filter(({ rootId }) => openLists.has(rootId))
  for (const thread of threads)
    if (!open.includes(thread))
      cache.removeQueries({ queryKey: messageKeys.thread(channelId, thread.rootId), exact: true })
  const isHeld = cache.getQueryData(messageKeys.pages(channelId)) !== undefined
  const pages = await Promise.all([
    isHeld ? loadAt(server, cache, channelId, {}) : null,
    ...open.map(({ rootId }) => reload(rootId)),
  ])
  return pages.flatMap(page => page?.items ?? [])
}

/**
 * Ask what changed since the pages held, and fold it into them: the conversation's and its threads'. A
 * thread can be open with nothing held of the conversation.
 */
export async function catchUp(server: Server, cache: Cache, channelId: string): Promise<number> {
  const key = messageKeys.pages(channelId)
  const held = cache.getQueryData<FeedWindow>(key)
  const threads = heldThreads(cache, channelId)
  const windows = [...(held ? [held] : []), ...threads.map(thread => thread.data)]
  if (windows.length === 0) return 0
  const since = Math.min(...windows.map(revOf))
  const { items, rev, reset } = changesReader.parse(
    await server.get(to(routes.changes, { id: channelId }, { since }))
  )
  let fresh: Message[] = items
  if (reset || held?.pages.some(page => page.byOther)) {
    fresh = await readAgain(server, cache, channelId, threads)
  } else {
    foldMessages(cache, channelId, items, root => openLists.get(root ?? channelId)?.current ?? true)
    raiseHeld(cache, channelId, threads, since, rev)
    cache.setQueryData<FeedWindow>(key, data =>
      data && savedAtOf(data)
        ? { ...data, pages: data.pages.map(page => ({ ...page, savedAt: null })) }
        : data
    )
  }
  if (held) noteArrived(cache, channelId, null, held, fresh)
  for (const { rootId, data } of threads) noteArrived(cache, channelId, rootId, data, fresh)
  return rev
}

/**
 * Threads read on another device while this one was not connected: reading moves no `rev`, so no change
 * says it, and the originals held here still say "New". Those are asked for again, a page at a time.
 */
export async function catchUpThreads(server: Server, cache: Cache, channelId: string) {
  const isNew = (m: Message) => m.thread?.unread === true
  const held = messagesOf(cache.getQueryData<FeedWindow>(messageKeys.pages(channelId)))
  let left = held.filter(isNew)
  for (let page = 0; page < MAX_PAGES && left.length > 0; page++) {
    const before = (left.at(-1) as Message).seq + 1
    const { items } = await askPage(server, channelId, { before }, null)
    for (const { id, thread } of items) {
      if (!thread || !left.some(m => m.id === id)) continue
      const seq = thread.unread ? (thread.lastReadSeq ?? 0) : thread.lastSeq
      if (seq > 0) noteThreadRead(cache, { channelId, rootId: id, seq })
    }
    const oldest = items[0]?.seq ?? 0
    left = left.filter(m => m.seq < Math.min(oldest, before - 1))
  }
  return 0
}

/** What to save of a conversation: its newest page as it is now, or nothing when that is not held. */
export function toSave(
  channel: Channel,
  data: FeedWindow | undefined,
  build?: string
): SavedConversation | null {
  if (!data || !holdsNewest(data) || savedAtOf(data)) return null
  const messages = messagesOf(data)
  // One this build cannot read is kept as it came: the next may.
  const items = messages.slice(-MESSAGE_PAGE_DEFAULT).map(rawOf) as Message[]
  const hasOlder = items.length < messages.length || Boolean(data.pages[0]?.hasOlder)
  const page = { items, hasOlder, hasNewer: false, rev: revOf(data) }
  return { channel, page, ...(build && { build }) }
}

/**
 * A saved conversation the person has left since: the list is asked for more often, so it knows
 * better. Nobody needs to be in a public channel to read it, and Echo's is never in the list.
 */
export const leftSince = (
  { channel, savedAt }: HeldChannel,
  mine: readonly Channel[] | undefined
): boolean =>
  savedAt !== null &&
  channel !== null &&
  channel.kind !== 'public' &&
  !channel.withEcho &&
  mine !== undefined &&
  !mine.some(one => one.id === channel.id)
