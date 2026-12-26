/** What is saved on the phone: whose it is, for how long, and that a wipe leaves nothing. */
import type { ConversationWithMessages } from '@rocketflare/kit-contracts/ai/chat'
import { beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ApiError, OfflineError } from '../../src/native/errors'
import { type Inbox, inboxOf, wordsOf } from '../../src/native/saved/keep'
import { loadSaved } from '../../src/native/saved/load'
import { createSavedStore, type FolderKind, type Scope } from '../../src/native/saved/store'
import { fakePhone } from './fake-phone'

const DAY = 86_400_000
const text = z.string()
const scope = (part: Partial<Scope> = {}): Scope => ({
  origin: 'https://app.example.com',
  userId: 'ann',
  tenantId: 'acme',
  ...part,
})

let phone: ReturnType<typeof fakePhone>
let store: ReturnType<typeof createSavedStore>
beforeEach(() => {
  phone = fakePhone()
  store = createSavedStore({ ...phone, maxAgeMs: 7 * DAY, maxBytes: 5000 })
})
const read = async (where: Scope, name = 'inbox') =>
  (await store.open(where).read(name, text))?.value ?? null

describe('whose it is', () => {
  it('is read back by the same person, organisation and server only', async () => {
    await store.open(scope()).write('inbox', 'for ann at acme')
    expect(await read(scope())).toBe('for ann at acme')
    expect(await read(scope({ userId: 'bob' }))).toBeNull()
    expect(await read(scope({ tenantId: 'globex' }))).toBeNull()
    expect(await read(scope({ origin: 'https://other.example.com' }))).toBeNull()
  })

  it('is refused when its file is put in somebody else’s folder', async () => {
    await store.open(scope()).write('inbox', 'for ann')
    await store.open(scope({ userId: 'bob' })).write('inbox', 'for bob')
    const [ann, bob] = [...phone.disk.keys()] as [string, string]
    phone.disk.set(bob, phone.disk.get(ann) as never)
    expect(await read(scope({ userId: 'bob' }))).toBeNull()
  })

  it('is out of reach through one that was closed, even for work already asked for', async () => {
    const mine = store.open(scope())
    await mine.write('inbox', 'old')
    const reading = mine.read('inbox', text)
    const writing = mine.write('inbox', 'late')
    mine.close()
    await writing
    expect(await reading).toBeNull()
    expect(await read(scope())).toBe('old')
  })

  it('closing while the disk is being read gives nothing', async () => {
    const mine = store.open(scope())
    await mine.write('inbox', 'old')
    phone.onRead = () => mine.close()
    expect(await mine.read('inbox', text)).toBeNull()
  })

  it('keeps only the folders of who is signed in', async () => {
    const scopes = [scope(), scope({ tenantId: 'globex' }), scope({ userId: 'bob' })]
    for (const s of scopes) await store.open(s).write('inbox', JSON.stringify(s))
    await store.person(scope().origin).write('session', 'ann')
    await store.keepOnly(scope().origin, [scope()])
    expect(await read(scope())).not.toBeNull()
    expect(await read(scopes[1] as Scope)).toBeNull()
    expect(await read(scopes[2] as Scope)).toBeNull()
    expect((await store.person(scope().origin).read('session', text))?.value).toBe('ann')
    expect(phone.disk.size).toBe(2)
  })

  it('takes no name that could leave the folder', async () => {
    for (const name of ['../x', 'chat-../../x', '/x', 'chat-a/b', '']) {
      await store.open(scope()).write(name, 'x')
    }
    expect(phone.disk.size).toBe(0)
  })
})

describe('files of the app’s own', () => {
  const put = async (where: Scope, kind: FolderKind = 'files') => {
    const folder = await store.open(where).folder(kind)
    phone.disk.set(`${folder}/photo`, { bytes: new Uint8Array(1), changedAt: phone.clock })
  }

  it('have a folder for each person and organisation, and none once it is closed', async () => {
    const mine = store.open(scope())
    const folder = await mine.folder('files')
    expect(folder).toBe(await store.open(scope()).folder('files'))
    expect(folder).not.toBe(await mine.folder('cache'))
    expect(folder).not.toBe(await store.open(scope({ userId: 'bob' })).folder('files'))
    mine.close()
    expect(await mine.folder('files')).toBeNull()
  })

  it('go with the person and the organisation, records or not', async () => {
    await put(scope())
    await put(scope({ tenantId: 'globex' }))
    await put(scope({ userId: 'bob' }), 'cache')
    await store.keepOnly(scope().origin, [scope()])
    expect([...phone.disk.keys()]).toEqual([`${await store.open(scope()).folder('files')}/photo`])
  })

  it('go with the wipe', async () => {
    await put(scope())
    await put(scope(), 'cache')
    await store.wipe()
    expect(phone.disk.size).toBe(0)
  })
})

describe('the wipe', () => {
  it('leaves nothing, whatever was asked for just before it', async () => {
    const mine = store.open(scope())
    for (let i = 0; i < 5; i++) mine.write(`chat-${i}`, 'x')
    await store.wipe()
    expect(phone.disk.size).toBe(0)
  })

  it('drops the key first, so that stopping half way still leaves nothing to read', async () => {
    await store.open(scope()).write('inbox', 'secret')
    phone.files.remove = async () => {
      throw new Error('stopped')
    }
    await store.wipe()
    expect(phone.disk.size).toBe(1)
    expect(await read(scope())).toBeNull()
  })
})

describe('how long, and how much', () => {
  it('is gone after the limit, and when the clock was set back', async () => {
    await store.open(scope()).write('inbox', 'x')
    phone.clock += 7 * DAY
    expect(await read(scope())).toBe('x')
    phone.clock += 1
    expect(await read(scope())).toBeNull()
    await store.open(scope()).write('inbox', 'y')
    phone.clock -= 1
    expect(await read(scope())).toBeNull()
  })

  it('old files go even if nobody reads them', async () => {
    await store.open(scope()).write('chat-1', 'x')
    phone.clock += 8 * DAY
    await store.open(scope()).write('chat-2', 'x')
    expect(phone.disk.size).toBe(1)
  })

  it('makes room with the oldest first, and drafts last', async () => {
    const mine = store.open(scope())
    await mine.write('draft-1', 'x'.repeat(1000))
    for (let i = 1; i <= 6; i++) {
      phone.clock += 1
      await mine.write(`chat-${i}`, 'x'.repeat(1000))
    }
    expect(phone.bytes()).toBeLessThanOrEqual(5000)
    expect(await read(scope(), 'draft-1')).not.toBeNull()
    expect(await read(scope(), 'chat-1')).toBeNull()
    expect(await read(scope(), 'chat-6')).not.toBeNull()
  })

  it('keeps no more of a kind than was asked, and touches no other kind or folder', async () => {
    const mine = store.open(scope())
    const elsewhere = store.open(scope({ tenantId: 'other' }))
    await elsewhere.write('order-0', 'x')
    await mine.write('orders', 'x')
    for (const id of [1, 2, 3, 1, 4]) {
      phone.clock += 1
      await mine.write(`order-${id}`, 'x', { most: 2 })
    }
    const kept = await Promise.all([1, 2, 3, 4].map(id => read(scope(), `order-${id}`)))
    expect(kept).toEqual(['x', null, null, 'x'])
    expect(await read(scope(), 'orders')).toBe('x')
    expect(await read(scope({ tenantId: 'other' }), 'order-0')).toBe('x')
  })

  it('does not keep one huge record, nor the old one it would replace', async () => {
    const mine = store.open(scope())
    await mine.write('inbox', 'small')
    await mine.write('inbox', 'x'.repeat(1_000_001))
    expect(phone.disk.size).toBe(0)
  })

  it('a disk that fails is a phone with nothing saved, not an error', async () => {
    phone.files.write = async () => {
      throw new Error('full')
    }
    await store.open(scope()).write('inbox', 'x')
    expect(await read(scope())).toBeNull()
  })
})

describe('loading a screen', () => {
  const load = (ask: () => Promise<string>, confirm = async () => true) =>
    loadSaved({ saved: store.open(scope()), confirm, name: 'inbox', schema: text, ask })
  const settled = () => new Promise(resolve => setTimeout(resolve, 5))

  it('saves an answer, and shows it with its date when there is no connection', async () => {
    expect(await load(async () => 'live')).toEqual({ data: 'live', savedAt: null })
    await settled()
    const offline = await load(() => Promise.reject(new OfflineError()))
    expect(offline).toEqual({ data: 'live', savedAt: new Date(phone.clock) })
  })

  it('saves nothing the server did not confirm', async () => {
    await load(
      async () => 'whose?',
      async () => false
    )
    await settled()
    expect(phone.disk.size).toBe(0)
  })

  it('a refusal is not an absence: it shows, and what was saved goes', async () => {
    await load(async () => 'live')
    await settled()
    await expect(load(() => Promise.reject(new ApiError(500, 'ill')))).rejects.toThrow('ill')
    // A server without the route says nothing of what is saved.
    await expect(
      load(() => Promise.reject(new ApiError(404, 'old', undefined, true)))
    ).rejects.toThrow('old')
    expect(await read(scope())).toBe('live')
    await expect(load(() => Promise.reject(new ApiError(403, 'no')))).rejects.toThrow('no')
    expect(await read(scope())).toBeNull()
  })

  it('says it is offline when nothing was saved', async () => {
    await expect(load(() => Promise.reject(new OfflineError()))).rejects.toThrow(OfflineError)
  })
})

it('the inbox is kept without what an agent asks', () => {
  const items = [
    { type: 'agent_run_awaiting_input', title: 'Ask needs you', body: 'Pay Sam 400?' },
    { type: 'welcome', title: 'Hello', body: 'Look around' },
  ]
  const kept = inboxOf({ items } as unknown as Inbox).items
  expect(kept.map(i => i.title)).toEqual(['Ask needs you', 'Hello'])
  expect(kept.map(i => i.body)).toEqual([null, 'Look around'])
})

describe('a chat', () => {
  it('is kept in words only: no tool call, no request', () => {
    const say = (role: string, content: string, more = {}) => ({
      id: content,
      role,
      content,
      ...more,
    })
    const card = { cards: [{ name: 'kit.approval', props: { to: 'sam@acme.example' } }] }
    const messages = [
      say('user', 'hello'),
      say('tool', '{"result":1}'),
      say('assistant', 'May I send it?', { toolCalls: [card] }),
      say('assistant', '', { toolCalls: [card] }),
    ]
    const kept = wordsOf({ title: 'T', messages } as unknown as ConversationWithMessages)
    expect(kept.messages.map(m => m.content)).toEqual(['hello', 'May I send it?'])
    expect(JSON.stringify(kept)).not.toContain('sam@acme.example')
    const long = Array.from({ length: 300 }, (_, i) => say('user', `m${i}`))
    const end = wordsOf({ messages: long } as unknown as ConversationWithMessages).messages
    expect([end.length, end[0]?.content]).toEqual([200, 'm100'])
  })
})
