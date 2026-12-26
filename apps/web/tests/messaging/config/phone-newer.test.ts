/** The phone app with a server that is newer than it, or older: what it cannot read takes nothing else down. */
import type { Message } from '@rocketflare/shared/messages/index'
import { messagesOf } from '@rocketflare/shared/messages/window'
import { heldThreads, noteThreadRead } from '@rocketflare/shared/messaging/cache'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  type Cache,
  catchUp,
  catchUpThreads,
  type FeedWindow,
  isGone,
  readChannel,
  readPage,
  type Server,
  savedSchema,
  toSave,
} from '../../../../mobile/src/conversation/feed'
import { refusalOf } from '../../../../mobile/src/conversation/refusal'
import { rowsOf } from '../../../../mobile/src/conversation/rows'
import { failureOf } from '../../../../mobile/src/files/shown'
import {
  channelListReader,
  isPartly,
  isUnknown,
  membersReader,
  messageReader,
  NewerThanApp,
  readMessage,
  readSent,
  searchReader,
  UPDATE,
  whoReactedReader,
} from '../../../../mobile/src/server/read'
import { ANN, CHANNEL, channel, fakeServer, idOf, ME, message, Refused } from './phone'

const wire = (value: unknown) => JSON.parse(JSON.stringify(value))
/** A kind of message this app does not know: its text is something else. */
const poll = (n: number, part: object = {}) => ({
  ...wire(message(n)),
  body: { poll: 'Lunch?' },
  ...part,
})

let far: ReturnType<typeof fakeServer>
let queries: Cache
let server: Server
/** What the server really sends in the place of some messages, by `seq`. */
let strange: Record<number, object>
const held = () => queries.getQueryData<FeedWindow>(messageKeys.pages(CHANNEL)) as FeedWindow
const seqs = () => messagesOf(held()).map(m => m.seq)

beforeEach(() => {
  far = fakeServer(120)
  strange = {}
  queries = new QueryClient()
  server = {
    async get(path) {
      const answer = (await far.get(path)) as { items?: Message[] }
      return answer.items
        ? { ...answer, items: answer.items.map(m => ({ ...m, ...(!m.rootId && strange[m.seq]) })) }
        : answer
    },
    load: async ({ ask }) => ({ data: await ask(), savedAt: null }),
    build: '2',
  }
})
async function open(param = {}) {
  const page = await readPage(server, CHANNEL, param)
  queries.setQueryData<FeedWindow>(messageKeys.pages(CHANNEL), {
    pages: [page],
    pageParams: [param],
  })
}

describe('a message this app does not know', () => {
  it('R6: shows who and when, with words to update, and the page around it is whole', async () => {
    strange = { 100: { body: { poll: 'Lunch?' }, reactions: 'many', thread: 7 } }
    await open()
    expect(seqs()).toEqual(Array.from({ length: 50 }, (_, i) => i + 71))
    const one = messagesOf(held()).find(m => m.seq === 100) as Message
    expect(isUnknown(one)).toBe(true)
    expect(one).toMatchObject({
      body: UPDATE,
      author: { name: 'Ann' },
      reactions: [],
      thread: null,
    })
    expect(one.createdAt).toEqual(message(100).createdAt)
    expect(messagesOf(held()).filter(m => isUnknown(m) || isPartly(m))).toHaveLength(1)
    // Never without the name and the time, under another of the same person's.
    const row = rowsOf(messagesOf(held())).find(r => r.kind === 'message' && r.message === one)
    expect(row).toMatchObject({ grouped: false })
  })

  it('R6: a kind that comes as a field of its own, with no text, is one too', () => {
    const empty = readMessage(wire({ ...message(1), body: '', poll: { question: 'Lunch?' } }))
    expect(empty && isUnknown(empty)).toBe(true)
    const deleted = readMessage(wire(message(1, { body: '', deletedAt: new Date() })))
    expect(deleted && isUnknown(deleted)).toBe(false)
  })

  it('R6: a part that cannot be read leaves the rest, and says so only where something is missing', () => {
    const file = {
      id: idOf(1),
      name: 'a.png',
      contentType: 'image/png',
      sizeBytes: 9,
      width: 1,
      height: 1,
    }
    const read = (part: object) => readMessage({ ...wire(message(1)), ...part }) as Message
    const files = read({ files: [file, { id: 7 }] })
    expect([files.files.length, files.body, isPartly(files)]).toEqual([1, 'message 1', true])
    const source = { id: idOf(2), channelId: CHANNEL, channelName: 'x', rootId: null, seq: 1 }
    const echo = read({ author: null, echo: { state: 'answered', sources: [source, {}] } })
    expect([echo.echo?.sources.length, isPartly(echo)]).toEqual([1, true])
    const state = read({ author: null, echo: { state: 'dreaming', sources: [] }, body: '' })
    expect([isUnknown(state), state.echo !== null]).toEqual([true, true])
    const privateTo = { mine: true, name: 'Ann' }
    const ask = { id: 'call-1', question: 'Book it?', details: [] }
    const asking = { state: 'asking', sources: [], privateTo, ask }
    const asked = read({ author: null, body: '', reactions: 'none', echo: asking })
    expect([asked.echo, isUnknown(asked)]).toMatchObject([asking, false])
    // Who did what beside it is not worth a word.
    const good = { emoji: '👍', count: 2, mine: false, names: ['Ann'] }
    const quiet = read({ reactions: [good, { emoji: 7 }], mentions: [{ id: 'all' }] })
    expect([quiet.reactions, quiet.mentions, isPartly(quiet)]).toEqual([[good], [], false])
    const thread = { replyCount: 2, lastSeq: 2, lastReplyAt: 'soon', repliers: [{}], unread: true }
    expect(read({ thread }).thread).toMatchObject({ replyCount: 2, repliers: [], unread: true })
    // An author of another kind still has a name, and nobody's rights.
    expect(read({ author: { kind: 'bot', name: 'CI' } }).author).toMatchObject({
      id: '',
      name: 'CI',
    })
    // What was removed for everyone is not brought back by a date this app cannot read.
    expect(read({ deletedAt: { at: 1 } })).toMatchObject({ body: '', deletedAt: expect.any(Date) })
  })

  it('R6: with no place among the others it is left out, and a page of nothing else is an error', async () => {
    strange = { 100: { seq: 'soon' } }
    await open()
    expect(seqs()).toHaveLength(49)
    strange = Object.fromEntries(far.messages.map(m => [m.seq, { rev: 'soon' }]))
    const failed = await readPage(server, CHANNEL, {}).catch((error: Error) => error)
    expect((failed as Error).name).toBe('ZodError')
    expect(isGone(failed)).toBe(false)
  })

  it('R6: pages before and after it, and the changes, go on from it', async () => {
    strange = { 21: poll(21), 71: poll(71), 70: poll(70) }
    await open()
    const [first] = messagesOf(held())
    expect(first?.seq).toBe(71)
    const older = await readPage(server, CHANNEL, { before: first?.seq })
    expect(older.items.map(m => m.seq)).toEqual(Array.from({ length: 50 }, (_, i) => i + 21))
    const newer = await readPage(server, CHANNEL, { after: older.items.at(-1)?.seq })
    expect(newer.items[0]?.seq).toBe(71)

    // A new one comes by the changes, and then becomes one this app knows.
    far.say()
    strange[121] = poll(121)
    expect(await catchUp(server, queries, CHANNEL)).toBe(121)
    expect(isUnknown(messagesOf(held()).at(-1) as Message)).toBe(true)
    far.change(121, { body: 'plain' })
    delete strange[121]
    expect(await catchUp(server, queries, CHANNEL)).toBe(122)
    expect(messagesOf(held()).at(-1)?.body).toBe('plain')
  })

  it('R6: it is saved as it came, with how far its thread was read, for an app that knows it', async () => {
    const thread = {
      replyCount: 1,
      lastSeq: 1,
      lastReplyAt: message(1).createdAt,
      repliers: [],
      unread: true,
      lastReadSeq: 0,
    }
    strange = { 120: { body: { poll: 'Lunch?' }, thread } }
    await open()
    noteThreadRead(queries, { channelId: CHANNEL, rootId: idOf(120), seq: 1 })
    const record = wire(toSave(channel(), held(), '2'))
    expect(record.page.items.at(-1)).toMatchObject({
      body: { poll: 'Lunch?' },
      thread: { unread: false },
    })
    const again = savedSchema.parse(record).page.items.at(-1) as Message
    expect([again.body, isUnknown(again), again.thread?.unread]).toEqual([UPDATE, true, false])
  })

  it('R6: a page saved by another build is shown, then asked for again in full', async () => {
    await open()
    const record = wire(toSave(channel(), held(), '1'))
    const offline: Server = {
      ...server,
      load: async ({ schema }) => ({ data: schema.parse(record), savedAt: new Date() }),
    }
    const pages = [await readPage(offline, CHANNEL, {})]
    expect(pages[0]).toMatchObject({ byOther: true, savedAt: expect.any(Date) })
    queries.setQueryData<FeedWindow>(messageKeys.pages(CHANNEL), { pages, pageParams: [{}] })
    // Nothing has changed since by the server's count, but the old build may have dropped something.
    far.messages[119] = { ...(far.messages[119] as Message), body: 'now readable' }
    await catchUp(server, queries, CHANNEL)
    expect(messagesOf(held()).at(-1)?.body).toBe('now readable')
    expect(held().pages.some(page => page.byOther || page.savedAt)).toBe(false)
    far.asked.length = 0
    await catchUp(server, queries, CHANNEL)
    expect(far.asked).toHaveLength(1)
  })

  it('R6: what was sent counts as sent, whatever the app makes of the answer', () => {
    const { message: sent, notInChannel } = readSent({ ...poll(9), notInChannel: 'nobody' })
    expect([sent.clientId, isUnknown(sent), notInChannel]).toEqual([idOf(9), true, []])
    expect(() => messageReader.parse({ id: 1 })).toThrow()
  })
})

describe('lists', () => {
  it('R6: a kind of channel this app does not know stays out of the list, and opens on the web', async () => {
    const group = { ...wire(channel({ id: idOf(1) })), kind: 'group' }
    const known = wire(channel())
    expect(channelListReader.parse({ items: [group, known] }).items.map(c => c.id)).toEqual([
      CHANNEL,
    ])
    expect(channelListReader.parse({ items: [group] }).items).toEqual([])
    expect(() => channelListReader.parse({ items: [{ id: 1 }] })).toThrow()
    const newer: Server = { ...server, get: async () => group }
    await expect(readChannel(newer, idOf(1))).rejects.toBeInstanceOf(NewerThanApp)
  })

  it('R6: a channel keeps its place with a setting this app does not know, or an older server has not', () => {
    const { notify, withEcho, canRemoveMembers, ...old } = wire(
      channel({ lastSeq: 4, lastReadSeq: 2, unread: true })
    )
    for (const one of [old, { ...old, notify: 'digest', people: [{ id: 'team' }] }])
      expect(channelListReader.parse({ items: [one] }).items).toMatchObject([
        { unread: true, notify: 'mentions', withEcho: false, people: [] },
      ])
  })

  it('R6: one person or result that cannot be read leaves the others', () => {
    const ann = { id: ANN, name: 'Ann', email: 'ann@example.com', avatarUrl: null, isCreator: true }
    expect(membersReader.parse({ items: [{ id: 'bot' }, ann] }).items).toEqual([ann])
    const who = { items: [{ emoji: '👍', people: [ann, { id: 'bot' }] }, { emoji: 1 }] }
    expect(whoReactedReader.parse(who).items).toMatchObject([{ people: [{ name: 'Ann' }] }])
    const hit = { kind: 'poll', title: 'Lunch?', snippet: null, ref: '1', href: '/channels/1' }
    expect(searchReader.parse({ items: [hit, { kind: 2 }], ranking: 'new' }).items).toEqual([hit])
  })
})

describe('an older server', () => {
  it('R6: without a route is not a conversation that is gone, and it says so', () => {
    const old = Object.assign(new Refused(404), {
      unknownRoute: true,
      message: 'The server does not have this yet.',
    })
    expect([isGone(old), isGone(new Refused(404))]).toEqual([false, true])
    expect([failureOf(old), failureOf(new Refused(404))]).toEqual(['lost', 'gone'])
    // What was written is kept, to be sent once the server can take it.
    expect(refusalOf(old, 'hello')).toEqual({ reason: 'The server does not have this yet.' })
    expect(refusalOf(new Refused(404), 'hello').cannot).toBe('never')
  })

  it('R6: what it leaves out of a message is not something missing', () => {
    const { reactions, files, echo, mentions, ...old } = wire(message(1))
    const read = readMessage(old) as Message
    expect(read).toMatchObject({ body: 'message 1', reactions: [], files: [], echo: null })
    expect([isUnknown(read), isPartly(read)]).toEqual([false, false])
  })
})

describe('threads read elsewhere while there was no connection', () => {
  it('R6: the originals held say so once the connection is back, and only those that do are asked for', async () => {
    for (const seq of [80, 100, 119]) far.reply(seq, {}, 0)
    await open()
    far.asked.length = 0
    // Two of them were read on another device: no change says it.
    const read = (seq: number) => {
      const root = far.messages[seq - 1] as Message
      const thread = { ...(root.thread as object), unread: false, lastReadSeq: 1 }
      far.messages[seq - 1] = { ...root, thread } as Message
    }
    read(80)
    read(119)
    await catchUp(server, queries, CHANNEL)
    const isNew = () => messagesOf(held()).flatMap(m => (m.thread?.unread ? [m.seq] : []))
    expect(isNew()).toEqual([80, 100, 119])
    far.asked.length = 0
    await catchUpThreads(server, queries, CHANNEL)
    expect(isNew()).toEqual([100])
    expect(far.asked).toHaveLength(1)
    read(100)
    await catchUpThreads(server, queries, CHANNEL)
    far.asked.length = 0
    await catchUpThreads(server, queries, CHANNEL)
    expect([isNew(), far.asked]).toEqual([[], []])
    expect(heldThreads(queries, CHANNEL)).toEqual([])
    expect(ME).not.toBe(ANN)
  })
})
