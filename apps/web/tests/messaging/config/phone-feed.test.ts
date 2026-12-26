/** The phone app's messages: catching up, and what opens with no signal. */
import {
  holdsNewest,
  type MessageWindow,
  messagesOf,
  newerThan,
  olderThan,
} from '@rocketflare/shared/messages/window'
import { arrivedKey, openLists, takeMessage } from '@rocketflare/shared/messaging/live'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  catchUp,
  type FeedWindow,
  isGone,
  leftSince,
  loadAt,
  MOST_SAVED,
  readChannel,
  readPage,
  type Server,
  savedAtOf,
  savedName,
  toSave,
} from '../../../../mobile/src/conversation/feed'
import { ANN, CHANNEL, channel, fakeDisk, fakeServer, idOf } from './phone'

/** By their addresses: these are the engine's own files, and this app is not checked against them. */
const engine = (path: string) =>
  import(
    /* @vite-ignore */ new URL(
      `../../../../../packages/plugin-mobile/src/native/${path}`,
      import.meta.url
    ).href
  )

const WHO = { origin: 'https://echo.test', userId: 'olivia', tenantId: 'acme' }
let cache: QueryClient
let far: ReturnType<typeof fakeServer>
let phone: ReturnType<typeof fakeDisk>
let server: Server
let saved: {
  write(name: string, value: unknown, options?: { most?: number }): Promise<void>
  close(): void
}
/** The phone of somebody signed in: `loadSaved` over the real store, as the screens use it. */
async function signIn(who: typeof WHO): Promise<Server> {
  const { loadSaved } = await engine('saved/load.ts')
  const { createSavedStore } = await engine('saved/store.ts')
  const { ApiError, OfflineError } = await engine('errors.ts')
  saved = createSavedStore(phone.options).open(who)
  const mine = saved
  const get = (path: string) =>
    far.get(path).catch(error => {
      throw error.status ? new ApiError(error.status, 'no') : new OfflineError()
    })
  return { get, load: o => loadSaved({ ...o, saved: mine, confirm: async () => false }) }
}

beforeEach(async () => {
  cache = new QueryClient()
  far = fakeServer(120)
  phone = fakeDisk()
  server = await signIn(WHO)
  openLists.set(CHANNEL, { current: true })
})
afterEach(() => openLists.clear())

const key = messageKeys.pages(CHANNEL)
const held = () => cache.getQueryData<FeedWindow>(key) as FeedWindow
const seqs = () => messagesOf(held()).map(m => m.seq)
const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
async function open(param = {}) {
  const page = await readPage(server, CHANNEL, param)
  cache.setQueryData<FeedWindow>(key, { pages: [page], pageParams: [param] })
}
const keep = (id = CHANNEL) =>
  saved.write(savedName(id), toSave(channel({ id }), held()), { most: MOST_SAVED })

describe('catching up', () => {
  it('R2: takes in what was sent, edited and deleted meanwhile, once each and in order', async () => {
    await open()
    far.say()
    far.change(118, { body: 'edited', editedAt: new Date() })
    far.change(119, { body: '', deletedAt: new Date() })
    far.say()
    await catchUp(server, cache, CHANNEL)
    await catchUp(server, cache, CHANNEL)
    expect(seqs()).toEqual(upTo(71, 122))
    const by = new Map(messagesOf(held()).map(m => [m.seq, m]))
    expect(by.get(118)?.body).toBe('edited')
    expect(by.get(119)?.deletedAt).toBeInstanceOf(Date)
    expect(cache.getQueryData(arrivedKey(CHANNEL, null))).toMatchObject({ seq: 122 })
  })

  it('R2: a message that came with its nudge is not there twice after asking', async () => {
    await open()
    const next = far.say()
    const payload = {
      entity: 'messaging:channels',
      arrived: { channelId: CHANNEL, seq: next.seq, authorId: ANN, message: next },
    }
    takeMessage({ type: 'entity.changed', payload }, { queryClient: cache })
    expect(seqs().at(-1)).toBe(121)
    await catchUp(server, cache, CHANNEL)
    expect(seqs()).toEqual(upTo(71, 121))
  })

  it('R2: after more than the server will list, the newest page takes its place', async () => {
    await open()
    far.changesMax = 10
    for (let i = 0; i < 80; i++) far.say()
    await catchUp(server, cache, CHANNEL)
    expect(seqs()).toEqual(upTo(151, 200))
    expect(holdsNewest(held())).toBe(true)
  })

  it('R2: in the middle of the history, new messages wait for their page', async () => {
    await open({ around: 40 })
    far.say()
    await catchUp(server, cache, CHANNEL)
    expect(seqs().at(-1)).toBeLessThan(121)
    expect(cache.getQueryData(arrivedKey(CHANNEL, null))).toMatchObject({ seq: 121 })
    await loadAt(server, cache, CHANNEL, {})
    expect(seqs().at(-1)).toBe(121)
  })

  it('R1: the pages before and after join on with nothing missing', async () => {
    await open({ around: 60 })
    const [first] = held().pages
    const older = await readPage(server, CHANNEL, olderThan(first as never) ?? {})
    const newer = await readPage(server, CHANNEL, newerThan(first as never) ?? {})
    const all: MessageWindow = { pages: [older, first as never, newer], pageParams: [] }
    const got = messagesOf(all).map(m => m.seq)
    expect(got).toEqual(upTo(got[0] as number, got.at(-1) as number))
    expect(got.length).toBeGreaterThan(100)
  })
})

describe('with no signal', () => {
  it('R4: opens the newest page as it was left, says when, then catches up', async () => {
    await open()
    far.say()
    await catchUp(server, cache, CHANNEL)
    await keep()
    phone.clock += 60_000
    cache.clear()

    far.down = true
    expect((await readChannel(server, CHANNEL)).channel?.name).toBe('general')
    // It would open at the first unread message, which only the server has.
    await open({ around: 30 })
    expect(seqs()).toEqual(upTo(72, 121))
    expect(savedAtOf(held())).toEqual(new Date(phone.clock - 60_000))
    await expect(catchUp(server, cache, CHANNEL)).rejects.toThrow()
    expect(savedAtOf(held())).not.toBeNull()

    far.down = false
    far.say()
    await catchUp(server, cache, CHANNEL)
    expect(seqs()).toEqual(upTo(72, 122))
    expect(savedAtOf(held())).toBeNull()
  })

  it('R4: an older page is not made up from the saved one', async () => {
    await open()
    await keep()
    far.down = true
    await expect(readPage(server, CHANNEL, { before: 71 })).rejects.toThrow()
  })

  it('R4: only the newest page is saved, and never a saved copy again', async () => {
    await open({ around: 40 })
    expect(toSave(channel(), held())).toBeNull()
    await open()
    const older = await readPage(server, CHANNEL, { before: 71 })
    cache.setQueryData<FeedWindow>(key, { pages: [older, ...held().pages], pageParams: [{}, {}] })
    const record = toSave(channel(), held())
    expect(record?.page.items.map(m => m.seq)).toEqual(upTo(71, 120))
    expect(record?.page.hasOlder).toBe(true)
    await keep()
    far.down = true
    await open()
    expect(toSave(channel(), held())).toBeNull()
  })

  it('R4: keeps the twenty saved last', async () => {
    await open()
    for (let i = 1; i <= MOST_SAVED + 3; i++) {
      phone.clock += 1000
      await keep(idOf(i))
    }
    far.down = true
    const opened = await Promise.all(
      upTo(1, MOST_SAVED + 3).map(i =>
        readPage(server, idOf(i), {}).then(
          () => true,
          () => false
        )
      )
    )
    expect(opened).toEqual([false, false, false, ...Array(MOST_SAVED).fill(true)])
  })

  it('R4: another person or workspace on the same phone sees nothing of it', async () => {
    await open()
    await keep()
    const before = server
    far.down = true
    for (const other of [
      { ...WHO, userId: 'priya' },
      { ...WHO, tenantId: 'bluebird' },
    ])
      await expect(readPage(await signIn(other), CHANNEL, {})).rejects.toThrow()
    server = await signIn(WHO)
    await expect(readPage(before, CHANNEL, {})).resolves.toBeDefined()
    saved.close()
    await expect(readPage(server, CHANNEL, {})).rejects.toThrow()
  })
})

describe('no longer there', () => {
  it('R4: a refusal forgets the saved copy', async () => {
    await open()
    await keep()
    far.gone = true
    await expect(readPage(server, CHANNEL, {}).catch(error => isGone(error))).resolves.toBe(true)
    expect(await readChannel(server, CHANNEL)).toEqual({ channel: null, savedAt: null })
    far.gone = false
    far.down = true
    await expect(readPage(server, CHANNEL, {})).rejects.toThrow()
  })

  it('R4: with no signal, one the list no longer has stays closed', () => {
    const at = new Date()
    const secret = channel({ kind: 'private' })
    expect(leftSince({ channel: secret, savedAt: at }, [])).toBe(true)
    expect(leftSince({ channel: secret, savedAt: at }, [secret])).toBe(false)
    expect(leftSince({ channel: secret, savedAt: at }, undefined)).toBe(false)
    expect(leftSince({ channel: secret, savedAt: null }, [])).toBe(false)
    expect(leftSince({ channel: channel(), savedAt: at }, [])).toBe(false)
    expect(leftSince({ channel: channel({ kind: 'dm', withEcho: true }), savedAt: at }, [])).toBe(
      false
    )
  })
})

it('an answer this app cannot read is an error to show, not something to draw', async () => {
  const strange: Server = { ...server, get: async () => ({ items: [{ seq: 'soon' }] }) }
  const failed = await readPage(strange, CHANNEL, {}).catch((error: Error) => error)
  expect((failed as Error).name).toBe('ZodError')
  expect(isGone(failed)).toBe(false)
})
