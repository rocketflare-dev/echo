/** The phone app's threads: where one opens, what comes in while it is open, and reading it. */
import type { Message } from '@rocketflare/shared/messages/index'
import { messagesOf, olderThan } from '@rocketflare/shared/messages/window'
import {
  heldThreads,
  noteThreadRead,
  rootOf,
  type ThreadWindow,
} from '@rocketflare/shared/messaging/cache'
import { arrivedKey, openLists } from '@rocketflare/shared/messaging/live'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { withThreadRead } from '@rocketflare/shared/threads/read'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  catchUp,
  type FeedWindow,
  heldMessage,
  loadAt,
  readPage,
  type Server,
} from '../../../../mobile/src/conversation/feed'
import { landingRow, rowsOf } from '../../../../mobile/src/conversation/rows'
import {
  isClosed,
  reaches,
  threadOpening,
  threadReadTo,
} from '../../../../mobile/src/conversation/thread'
import { withFreshTop } from '../../../../mobile/src/fresh-on-top'
import { ANN, CHANNEL, fakeServer, idOf, ME, message } from './phone'

const ROOT = idOf(1)
const OTHER = idOf(2)
let cache: QueryClient
let far: ReturnType<typeof fakeServer>
let server: Server
beforeEach(() => {
  cache = new QueryClient()
  far = fakeServer(3)
  server = {
    get: far.get,
    load: async ({ ask }) => ({ data: await ask(), savedAt: null }),
  }
})
afterEach(() => openLists.clear())

const threadKey = (rootId = ROOT) => messageKeys.thread(CHANNEL, rootId)
const thread = (rootId = ROOT) => cache.getQueryData<ThreadWindow>(threadKey(rootId))
const said = (rootId = ROOT) => messagesOf(thread(rootId)).map(m => m.seq)
const original = () =>
  messagesOf(cache.getQueryData<FeedWindow>(messageKeys.pages(CHANNEL))).find(m => m.id === ROOT)
const replies = (count: number, rootSeq = 1, readTo: number | null = null) => {
  for (let i = 0; i < count; i++) far.reply(rootSeq, {}, readTo)
}
async function openConversation() {
  const page = await readPage(server, CHANNEL, {})
  cache.setQueryData<FeedWindow>(messageKeys.pages(CHANNEL), { pages: [page], pageParams: [{}] })
}
/** As its screen does: shown, and at its newest reply. */
async function openThread(param = {}, rootId = ROOT) {
  openLists.set(rootId, { current: true })
  await loadAt(server, cache, CHANNEL, param, { rootId })
}

describe('where a thread opens', () => {
  const root = (lastReadSeq: number | null | undefined, unread: boolean) =>
    message(1, {
      thread: {
        replyCount: 9,
        lastSeq: 9,
        lastReplyAt: new Date(),
        repliers: [],
        unread,
        lastReadSeq,
      },
    })

  it('R1: a thread opens at a linked reply, else the first unread one, else the newest', () => {
    expect(threadOpening(root(4, true), 7)).toEqual({ around: 7 })
    expect(threadOpening(root(4, true))).toEqual({ around: 5 })
    expect(threadOpening(root(0, true))).toEqual({ around: 1 })
    expect(threadOpening(root(9, false))).toEqual({})
    // Not theirs, not held yet, or a server that does not say how far they read.
    expect(threadOpening(root(null, false))).toEqual({})
    expect(threadOpening(undefined)).toEqual({})
    expect(threadOpening(root(undefined, true))).toEqual({})
  })

  it('R1: it lands on the New line, under the original and not on it', async () => {
    replies(80, 1, 30)
    const page = await readPage(server, CHANNEL, threadOpening(far.messages[0]), ROOT)
    const newFrom = page.items.find(m => m.seq > (threadReadTo(page.root) as number))?.id
    const rows = rowsOf(page.items, newFrom, [], ME, {
      root: page.root as Message,
      hasOlder: page.hasOlder,
    })
    expect(rows.slice(0, 4).map(row => row.kind)).toEqual(['day', 'root', 'replies', 'older'])
    const at = landingRow(rows, undefined)
    expect([rows[at]?.kind, rows[at + 1]]).toMatchObject(['new', { message: { seq: 31 } }])
    // The original's own number is the conversation's: a link to reply 1 is not a link to it.
    expect(rows[landingRow(rows, page.items[0]?.seq)]?.kind).toBe('message')
  })

  it('R1: the New line waits until the first unread reply is loaded', () => {
    expect(reaches(30, 31, true)).toBe(true)
    expect(reaches(30, 60, true)).toBe(false)
    expect(reaches(30, 60, false)).toBe(true)
    expect(reaches(null, 1, false)).toBe(false)
  })

  it('R1: it pages back by the replies’ own numbers, to the first', async () => {
    replies(70)
    const newest = await readPage(server, CHANNEL, {}, ROOT)
    expect([newest.items[0]?.seq, newest.items.at(-1)?.seq]).toEqual([21, 70])
    const older = await readPage(server, CHANNEL, olderThan(newest) ?? {}, ROOT)
    expect([older.items[0]?.seq, older.items.at(-1)?.seq, older.hasOlder]).toEqual([1, 20, false])
  })

  it('R1: a deleted original takes replies only if it has some', () => {
    const deletedAt = new Date()
    expect(isClosed(message(1, { deletedAt }))).toBe(true)
    expect(isClosed({ ...root(null, false), deletedAt })).toBe(false)
    expect(isClosed(message(1))).toBe(false)
    expect(isClosed(undefined)).toBe(false)
  })
})

describe('what comes in', () => {
  it('R1: a live reply is in the open thread, counted on the original, and not in the conversation', async () => {
    replies(2)
    await openConversation()
    await openThread()
    far.reply(1)
    await catchUp(server, cache, CHANNEL)
    expect(said()).toEqual([1, 2, 3])
    expect(rootOf(thread())?.thread?.replyCount).toBe(3)
    expect(original()?.thread?.replyCount).toBe(3)
    const held = messagesOf(cache.getQueryData<FeedWindow>(messageKeys.pages(CHANNEL)))
    expect(held.map(m => m.seq)).toEqual([1, 2, 3])
  })

  it('R1: a thread opened by a link, with nothing held of its conversation, is live too', async () => {
    replies(1)
    await openThread()
    far.reply(1)
    far.reply(2)
    await catchUp(server, cache, CHANNEL)
    expect(said()).toEqual([1, 2])
    expect(cache.getQueryData(messageKeys.pages(CHANNEL))).toBeUndefined()
  })

  it('R3: a reply edited or deleted elsewhere changes in the open thread', async () => {
    replies(2)
    await openThread()
    const [one, two] = far.replies as [Message, Message]
    far.replies[0] = { ...one, body: 'edited', editedAt: new Date(), rev: far.rev() + 1 }
    far.replies[1] = { ...two, body: '', deletedAt: new Date(), rev: far.rev() + 1 }
    await catchUp(server, cache, CHANNEL)
    const [first, second] = messagesOf(thread())
    expect([first?.body, second?.deletedAt instanceof Date]).toEqual(['edited', true])
  })

  it('R1: replies below the screen are noted for the thread and not for the conversation', async () => {
    replies(1)
    await openConversation()
    await openThread()
    far.reply(1)
    await catchUp(server, cache, CHANNEL)
    expect(cache.getQueryData(arrivedKey(CHANNEL, ROOT))).toBeDefined()
    expect(cache.getQueryData(arrivedKey(CHANNEL, null))).toBeUndefined()
  })
})

describe('too much to list', () => {
  beforeEach(async () => {
    replies(2)
    replies(2, 2)
    await openConversation()
    await openThread()
    await loadAt(server, cache, CHANNEL, {}, { rootId: OTHER })
    far.changesMax = 1
  })

  it('R1: a reset reads the open thread again and forgets the ones not on screen', async () => {
    replies(60)
    await catchUp(server, cache, CHANNEL)
    expect(said().at(-1)).toBe(62)
    expect(original()?.thread?.replyCount).toBe(62)
    expect(heldThreads(cache, CHANNEL).map(t => t.rootId)).toEqual([ROOT])
  })

  it('R1: a reset with a thread that is gone still brings the conversation up to date', async () => {
    far.say()
    far.say()
    far.messages[0] = { ...(far.messages[0] as Message), id: idOf(77) }
    await catchUp(server, cache, CHANNEL)
    expect(thread()).toBeUndefined()
    const held = messagesOf(cache.getQueryData<FeedWindow>(messageKeys.pages(CHANNEL)))
    expect(held.at(-1)?.seq).toBe(5)
  })

  it('R1: a reset with no answer keeps what is shown', async () => {
    replies(3)
    const { get } = server
    server.get = path =>
      path.endsWith('/thread') ? Promise.reject(new Error('offline')) : get(path)
    await expect(catchUp(server, cache, CHANNEL)).rejects.toThrow('offline')
    expect(said()).toEqual([1, 2])
  })
})

describe('reading a thread', () => {
  it('R1: reading it takes New off the original wherever it is held, and newer replies put it back', async () => {
    replies(3, 1, 1)
    await openConversation()
    await openThread()
    expect(original()?.thread?.unread).toBe(true)
    noteThreadRead(cache, { channelId: CHANNEL, rootId: ROOT, seq: 3 })
    for (const root of [original(), rootOf(thread()), heldMessage(cache, CHANNEL, ROOT)])
      expect(root?.thread).toMatchObject({ unread: false, lastReadSeq: 3 })
    far.reply(1)
    await catchUp(server, cache, CHANNEL)
    expect(original()?.thread).toMatchObject({ unread: true, lastSeq: 4 })
  })

  it('R1: read on another device up to a point, the replies after it stay new', () => {
    replies(5, 1, 1)
    const root = far.messages[0] as Message
    expect(withThreadRead(root, 3).thread).toMatchObject({ unread: true, lastReadSeq: 3 })
    // Never backwards, and nothing to change once read.
    expect(withThreadRead(withThreadRead(root, 3), 2).thread?.lastReadSeq).toBe(3)
    const read = withThreadRead(root, 5)
    expect(withThreadRead(read, 5)).toBe(read)
  })

  it('R1: the first unread reply is one somebody else wrote', () => {
    const items = [message(4, { author: { id: ME, name: 'Me', avatarUrl: null } }), message(5)]
    expect(items[1]?.author?.id).toBe(ANN)
    expect(rowsOf(items, items[1]?.id).filter(row => row.kind === 'new')).toHaveLength(1)
  })
})

describe('Back', () => {
  const stack = (...keys: string[]) => ({
    index: keys.length - 1,
    routes: keys.map(key => ({ key })),
  })
  const moved = (from: string[], to: string[]) =>
    withFreshTop(stack(...from), { state: stack(...to), affectedRouteKey: to.at(-1) })

  it('R1: a conversation open further down comes to the top as a new screen, and the rest keep theirs', () => {
    const { state, affectedRouteKey } = moved(['tabs', 'a', 'echo'], ['tabs', 'echo', 'a'])
    expect(state.routes.map(r => r.key)).toEqual(['tabs', 'echo', 'a~'])
    expect(affectedRouteKey).toBe('a~')
    // And again: never a key that is still on the stack.
    const again = moved(['tabs', 'a~', 'echo'], ['tabs', 'echo', 'a~'])
    expect(again.state.routes.map(r => r.key)).toEqual(['tabs', 'echo', 'a'])
  })

  it('R1: a new screen, the one on top and one gone back to are left as they are', () => {
    for (const [from, to] of [
      [['tabs'], ['tabs', 'a']],
      [
        ['tabs', 'a'],
        ['tabs', 'a'],
      ],
      [
        ['tabs', 'a', 'thread'],
        ['tabs', 'a'],
      ],
    ] as const)
      expect(moved([...from], [...to]).state.routes.map(r => r.key)).toEqual(to)
  })
})
