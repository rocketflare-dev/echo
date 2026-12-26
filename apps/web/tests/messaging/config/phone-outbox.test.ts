/** What the phone app does with a message between Send and the server's yes. */

import {
  MESSAGE_BODY_MAX,
  type Message,
  messagePageSchema,
} from '@rocketflare/shared/messages/index'
import { stillUnsent } from '@rocketflare/shared/messages/outbox'
import { messagesOf, savedClientIds } from '@rocketflare/shared/messages/window'
import { foldMessages } from '@rocketflare/shared/messaging/cache'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  catchUp,
  type FeedWindow,
  MOST_SAVED,
  type Server,
  savedName,
} from '../../../../mobile/src/conversation/feed'
import {
  canRetry,
  createOutbox,
  MOST_CHARS,
  OUTBOX,
  savedSchema,
  type Unsent,
  unsentIn,
} from '../../../../mobile/src/conversation/outbox'
import { rowsOf } from '../../../../mobile/src/conversation/rows'
import { ANN, CHANNEL, fakeDisk, fakeServer, idOf, ME, message } from './phone'

const WHO = { origin: 'https://echo.test', userId: 'olivia', tenantId: 'acme' }
const PLACE = { channelId: CHANNEL, rootId: null }
const refusal = (status: number, code?: string, words = '') =>
  Object.assign(new Error(words), { status, code })
const settle = () => new Promise(done => setTimeout(done, 5))

let phone: ReturnType<typeof fakeDisk>
let far: ReturnType<typeof fakeServer>
let posts: { clientId: string; body: string }[]
/** What each request meets: `lost` is saved, and its answer never arrives. */
let network: 'up' | 'down' | 'lost' | 'hangs' | Error
let ids: number

/** The server saves a `clientId` once and answers it with the same message ever after. */
async function post({ clientId, body, rootId }: Unsent): Promise<Message> {
  posts.push({ clientId, body })
  if (network === 'hangs') return new Promise(() => {})
  if (network === 'down') throw new Error('offline')
  if (network instanceof Error) throw network
  const mine = { id: ME, name: 'Olivia', avatarUrl: null }
  const held =
    far.messages.find(m => m.clientId === clientId) ??
    far.say({ clientId, body, rootId, author: mine })
  if (network === 'lost') throw new Error('offline')
  return held
}

/** The app as it starts for somebody, over the phone's real store. */
async function openApp(who = WHO) {
  const { createSavedStore } = await import(
    /* @vite-ignore */ new URL(
      '../../../../../packages/plugin-mobile/src/native/saved/store.ts',
      import.meta.url
    ).href
  )
  const saved = createSavedStore(phone.options).open(who)
  const landed: Message[] = []
  const refused: string[] = []
  const outbox = createOutbox({
    newId: () => idOf(ids++),
    read: async () => (await saved.read(OUTBOX, savedSchema))?.value,
    write: all => (all.length ? saved.write(OUTBOX, all) : saved.remove(OUTBOX)),
    post,
    // Files: `phone-files.test.ts`.
    upload: async () => {
      throw new Error('not used')
    },
    drop: () => {},
    keepOnly: () => {},
    saved: m => landed.push(m),
    refused: (_, cannot) => refused.push(cannot),
  })
  const stop = outbox.start()
  await settle()
  return { outbox, saved, landed, refused, stop }
}
const send = (app: Awaited<ReturnType<typeof openApp>>, body: string, place = PLACE) =>
  app.outbox.send(place, body, [])
const first = (app: Awaited<ReturnType<typeof openApp>>) => app.outbox.all()[0] as Unsent

beforeEach(() => {
  phone = fakeDisk()
  far = fakeServer(3)
  posts = []
  network = 'up'
  ids = 900
})

describe('sending', () => {
  it('R2: shows at once, and goes when the server has it', async () => {
    const app = await openApp()
    void send(app, 'hello')
    expect(app.outbox.all()).toMatchObject([{ body: 'hello', failed: false }])
    await settle()
    expect(app.outbox.all()).toEqual([])
    expect(app.landed.map(m => m.body)).toEqual(['hello'])
    expect(phone.disk.size).toBe(0)
  })

  it('R2: several sent quickly arrive one at a time, in the order they were sent', async () => {
    const app = await openApp()
    for (const body of ['one', 'two', 'three', 'four']) void send(app, body)
    await settle()
    expect(far.messages.slice(3).map(m => m.body)).toEqual(['one', 'two', 'three', 'four'])
  })

  it('R2: every try of a message has the same clientId, and a lost answer leaves one copy', async () => {
    const app = await openApp()
    network = 'lost'
    void send(app, 'hello')
    await settle()
    expect(first(app).failed).toBe(true)
    app.outbox.retry(first(app).clientId)
    await settle()
    network = 'up'
    app.outbox.retry(first(app).clientId)
    app.outbox.retry(first(app).clientId)
    await settle()
    expect(posts).toHaveLength(3)
    expect(new Set(posts.map(p => p.clientId)).size).toBe(1)
    expect(far.messages.filter(m => m.body === 'hello')).toHaveLength(1)
    expect(app.outbox.all()).toEqual([])
  })

  it('R2: a message behind one that failed is not sent ahead of it', async () => {
    const app = await openApp()
    network = 'down'
    void send(app, 'one')
    void send(app, 'two')
    await settle()
    expect(posts.map(p => p.body)).toEqual(['one'])
    expect(app.outbox.all().map(one => one.failed)).toEqual([true, true])
  })

  it('R2: a thread and its channel do not wait for each other, and keep apart', async () => {
    const app = await openApp()
    network = 'hangs'
    const thread = { channelId: CHANNEL, rootId: idOf(1) }
    void send(app, 'in the channel')
    void app.outbox.send(thread, 'in the thread', [])
    await settle()
    expect(posts.map(p => p.body)).toEqual(['in the channel', 'in the thread'])
    expect(unsentIn(app.outbox.all(), thread).map(one => one.body)).toEqual(['in the thread'])
  })
})

describe('one row for one message', () => {
  const orders = [
    ['answer', 'nudge', 'changes'],
    ['answer', 'changes', 'nudge'],
    ['nudge', 'answer', 'changes'],
    ['nudge', 'changes', 'answer'],
    ['changes', 'answer', 'nudge'],
    ['changes', 'nudge', 'answer'],
  ] as const
  it.each(orders)(
    'R2: never shown twice or missed when they come as %s, %s, %s',
    async (...order) => {
      const cache = new QueryClient()
      const server: Server = {
        get: path => far.get(path),
        load: async () => {
          throw new Error('not used')
        },
      }
      const key = messageKeys.pages(CHANNEL)
      const page = messagePageSchema.parse(await far.get(`/channels/${CHANNEL}/messages`))
      cache.setQueryData<FeedWindow>(key, {
        pages: [page],
        pageParams: [{}],
      })
      let waiting: readonly Unsent[] = [
        {
          ...PLACE,
          clientId: idOf(900),
          body: 'hello',
          mentions: [],
          files: [],
          createdAt: new Date(),
          failed: false,
        },
      ]
      const shown = () => {
        const messages = messagesOf(cache.getQueryData<FeedWindow>(key))
        const rows = rowsOf(
          messages,
          undefined,
          stillUnsent(waiting, savedClientIds(messages, ME)),
          ME
        )
        return rows.filter(
          row =>
            (row.kind === 'message' && row.message.clientId === idOf(900)) || row.kind === 'unsent'
        )
      }
      expect(shown()).toHaveLength(1)
      const answer = await post(waiting[0] as Unsent)
      for (const step of order) {
        if (step === 'changes') await catchUp(server, cache, CHANNEL)
        else foldMessages(cache, CHANNEL, [answer], () => true)
        if (step === 'answer') waiting = []
        expect(shown()).toHaveLength(1)
      }
      expect(shown()[0]?.kind).toBe('message')
    }
  )

  it('R2: a message of somebody else with that clientId hides nothing', () => {
    const others = message(4, {
      clientId: idOf(900),
      author: { id: ANN, name: 'Ann', avatarUrl: null },
    })
    expect(savedClientIds([others], ME).has(idOf(900))).toBe(false)
  })
})

describe('with no signal', () => {
  it('R4: an unsent message waits for a tap, and is never sent by itself', async () => {
    const app = await openApp()
    network = 'down'
    void send(app, 'hello')
    await settle()
    network = 'up'
    await settle()
    expect(posts).toHaveLength(1)
    void send(app, 'a later one')
    await settle()
    expect(posts.map(p => p.body)).toEqual(['hello', 'a later one'])
    expect(app.outbox.all()).toMatchObject([{ body: 'hello', failed: true }])
  })

  it('R4: unsent text is there after a restart, and is still not sent by itself', async () => {
    const app = await openApp()
    network = 'down'
    void app.outbox.send(PLACE, `hi <@${ANN}>`, [{ id: ANN, name: 'Ann' }])
    void send(app, 'two')
    await settle()
    network = 'up'
    const again = await openApp()
    expect(again.outbox.all()).toMatchObject([
      { body: `hi <@${ANN}>`, mentions: [{ name: 'Ann' }], failed: true },
      { body: 'two', failed: true },
    ])
    expect(posts).toHaveLength(1)
  })

  it('R4: one the app was killed on while sending comes back as not sent, and a retry does not double it', async () => {
    const app = await openApp()
    network = 'lost'
    // Killed once the server has it: nothing after this line of the first app counts.
    await send(app, 'hello')
    const kept = new Map(phone.disk)
    await settle()
    phone.disk.clear()
    for (const [path, file] of kept) phone.disk.set(path, file)
    network = 'up'
    const again = await openApp()
    expect(first(again)).toMatchObject({ body: 'hello', failed: true })
    again.outbox.retry(first(again).clientId)
    await settle()
    expect(far.messages.filter(m => m.body === 'hello')).toHaveLength(1)
    expect(again.outbox.all()).toEqual([])
    expect((await openApp()).outbox.all()).toEqual([])
  })

  it('R4: one that is deleted is gone from the phone too', async () => {
    const app = await openApp()
    network = 'down'
    void send(app, 'hello')
    await settle()
    app.outbox.forget(new Set([first(app).clientId]))
    await settle()
    expect((await openApp()).outbox.all()).toEqual([])
  })

  it('R4: the next person sees and sends nothing of it, and it is still its writer’s', async () => {
    const app = await openApp()
    network = 'hangs'
    void send(app, 'one')
    void send(app, 'two')
    await settle()
    app.stop()
    app.saved.close()
    network = 'up'
    const other = await openApp({ ...WHO, userId: 'priya' })
    const elsewhere = await openApp({ ...WHO, tenantId: 'other' })
    await settle()
    expect([...other.outbox.all(), ...elsewhere.outbox.all()]).toEqual([])
    expect(posts.map(p => p.body)).toEqual(['one'])
    expect((await openApp()).outbox.all().map(one => one.body)).toEqual(['one', 'two'])
  })

  it('R4: saved pages never push unsent text out, however full the phone’s store is', async () => {
    const app = await openApp()
    network = 'down'
    void send(app, 'hello')
    await settle()
    for (let i = 0; i < 15; i++) {
      phone.clock += 1000
      await app.saved.write(`chat-${i}`, 'x'.repeat(900_000))
      await app.saved.write(savedName(idOf(i)), 'x'.repeat(900_000), { most: MOST_SAVED })
    }
    expect(phone.disk.size).toBeLessThan(15)
    expect((await openApp()).outbox.all()).toMatchObject([{ body: 'hello' }])
  })

  it('R4: opening the app starts the seven days again', async () => {
    const app = await openApp()
    network = 'down'
    void send(app, 'hello')
    await settle()
    for (let i = 0; i < 4; i++) {
      phone.clock += 5 * 86_400_000
      expect((await openApp()).outbox.all()).toHaveLength(1)
      await settle()
    }
  })

  it('R4: says when no more can wait, and leaves the text with the person', async () => {
    const app = await openApp()
    network = 'down'
    void send(app, 'x'.repeat(MOST_CHARS - 1000))
    await settle()
    expect(send(app, 'y'.repeat(2000))).toBeNull()
    expect(app.outbox.all()).toHaveLength(1)
    expect((await openApp()).outbox.all()).toHaveLength(1)
  })

  it('R4: one record that cannot be read does not take the others with it', () => {
    const good = { ...PLACE, clientId: idOf(1), body: 'hello', mentions: [], createdAt: new Date() }
    const kept = JSON.parse(JSON.stringify([{ body: 1 }, good]))
    expect(savedSchema.parse(kept)).toMatchObject([{ body: 'hello', failed: true }])
  })
})

describe('refused', () => {
  it.each([
    [
      'removed from the channel',
      refusal(403, 'not_in_channel'),
      /not in this channel any more/,
      'left',
    ],
    ['the conversation has closed', refusal(404), /not open to you/, 'never'],
    [
      'the thread’s first message was deleted',
      refusal(409, 'message_deleted'),
      /was deleted/,
      'never',
    ],
    [
      'a refusal in the server’s words',
      refusal(403, 'x', 'Only owners may.'),
      /Only owners/,
      'never',
    ],
  ])('R2: %s: says so, and offers no retry that cannot work', async (_, error, words, cannot) => {
    const app = await openApp()
    network = error
    void send(app, 'hello')
    void send(app, 'next')
    await settle()
    expect(first(app)).toMatchObject({ failed: true, cannot })
    expect(first(app).reason).toMatch(words)
    expect(canRetry(first(app), false)).toBe(false)
    expect(app.refused).toContain(cannot)
    // It holds up nothing behind it.
    expect(posts.map(p => p.body)).toEqual(['hello', 'next'])
  })

  it('R2: too long', async () => {
    const app = await openApp()
    network = refusal(400)
    void send(app, 'x'.repeat(MESSAGE_BODY_MAX + 1))
    await settle()
    expect(first(app)).toMatchObject({ reason: 'It is too long.', cannot: 'never' })
  })

  it('R2: someone who is back in the channel can try again', async () => {
    const app = await openApp()
    network = refusal(403, 'not_in_channel')
    void send(app, 'hello')
    await settle()
    expect(canRetry(first(app), true)).toBe(true)
  })

  it('R2: a server that is busy or broken can be tried again', async () => {
    const app = await openApp()
    for (const status of [429, 500, 503]) {
      network = refusal(status)
      void send(app, `${status}`)
    }
    await settle()
    expect(app.outbox.all().every(one => canRetry(one, true))).toBe(true)
  })
})
