/**
 * Home (`@rocketflare/shared/home`): what is on a person's page, that it is theirs alone, and what takes a line
 * away. The rows that reading would make are written here by hand. A test's name starts with the rule it proves.
 */

import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createTestEnv,
  createTestSession,
  createTestUser,
  json,
  sessionCookieHeader,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import {
  HOME_DAYS,
  HOME_ITEMS_MAX,
  type Home,
  type HomeKind,
  homeSchema,
  MESSAGING_HOME_ENTITY,
} from '@rocketflare/shared/home/index'
import { eq, sql } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { messagingHomeItems, messagingMessages, messagingOwnNoticing } from '@/messaging/db/schema'
import { conversation, ids, type Person, told } from './conversation'

const db = setupTestDatabase()
const { workspace, person, channel, leave, send, call, url } = conversation(db)
const API = '/api/messaging'

async function world() {
  const w = await workspace()
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben, w.cat], w.ann)
  const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
  const dm = await channel(w.tenantId, 'dm', [w.ann, w.ben])
  /** A line reading would have made. */
  const found = (who: Person, kind: HomeKind, channelId: string, messageId: string) =>
    db
      .insert(messagingHomeItems)
      .values({ tenantId: w.tenantId, userId: who.id, kind, channelId, messageId })
  return { ...w, open, closed, dm, found }
}

const home = async (who: Person): Promise<Home> => {
  const res = await call(who, 'GET', `${API}/home`)
  expect(res.status).toBe(200)
  return homeSchema.parse(await json(res))
}
const lines = async (who: Person) => {
  const page = await home(who)
  const of = (list: Home['needsYou']) => list.map(one => `${one.kind} ${one.text}`)
  return {
    needsYou: of(page.needsYou),
    promised: of(page.promised),
    waiting: of(page.waiting),
  }
}
const nothing = { needsYou: [], promised: [], waiting: [] }
const settle = (
  who: Person,
  kind: HomeKind,
  messageId: string,
  done = true,
  env = createTestEnv()
) => call(who, 'PUT', `${API}/home/items`, { kind, messageId, done }, env)
const at = (name: Person, words: string) => `<@${name.id}> ${words}`

/** Ann with one line of each kind that names her. */
async function filled() {
  const w = await world()
  const promise = await send(w.ann, w.closed, 'I will move it')
  const waiting = await send(w.ann, w.closed, 'who has the key?')
  const asked = await send(w.ben, w.closed, 'can you check the invoice?')
  const mention = await send(w.ben, w.open, at(w.ann, 'look'))
  await send(w.ben, w.dm, 'lunch?')
  await w.found(w.ann, 'promise', w.closed, promise.id)
  await w.found(w.ann, 'waiting', w.closed, waiting.id)
  await w.found(w.ann, 'asked', w.closed, asked.id)
  return { ...w, promise, waiting, asked, mention }
}

describe('what is on Home', () => {
  it('R1: asked, mentions and unread direct messages newest first, then promises and questions', async () => {
    const w = await filled()
    expect(await lines(w.ann)).toEqual({
      needsYou: [
        'direct lunch?',
        `mention @${w.ann.name} look`,
        'asked can you check the invoice?',
      ],
      promised: ['promise I will move it'],
      waiting: ['waiting who has the key?'],
    })
    expect((await home(w.ann)).needsYou[0]).toMatchObject({
      channelId: w.dm,
      author: { id: w.ben.id },
    })
  })

  it('R1: a message is there once, and a question asked in a direct message stands for it', async () => {
    const w = await world()
    const named = await send(w.ben, w.open, at(w.ann, 'can you?'))
    await w.found(w.ann, 'asked', w.open, named.id)
    const question = await send(w.ben, w.dm, 'are you in today?')
    await send(w.ben, w.dm, 'or tomorrow')
    await w.found(w.ann, 'asked', w.dm, question.id)
    expect((await lines(w.ann)).needsYou).toEqual([
      'asked are you in today?',
      `asked @${w.ann.name} can you?`,
    ])
  })

  it('R1: a mention goes once they have written after it, in the same place', async () => {
    const w = await world()
    await send(w.ben, w.open, at(w.ann, 'one'))
    const root = await send(w.ben, w.open, 'a thread')
    await send(w.ben, w.open, at(w.ann, 'in the thread'), root.id)
    // A reply in another thread is not an answer to either.
    const other = await send(w.ben, w.open, 'another')
    await send(w.ann, w.open, 'noted', other.id)
    expect((await lines(w.ann)).needsYou).toHaveLength(2)
    await send(w.ann, w.open, 'on it', root.id)
    expect((await lines(w.ann)).needsYou).toEqual([`mention @${w.ann.name} one`])
    await send(w.ann, w.open, 'done')
    expect((await lines(w.ann)).needsYou).toEqual([])
    const last = await send(w.ben, w.open, at(w.ann, 'again'))
    await send(w.ann, w.open, 'yes', last.id)
    expect((await lines(w.ann)).needsYou).toEqual([])
  })

  it('R1: a channel-wide mention is not there', async () => {
    const w = await world()
    await send(w.ben, w.open, '<!channel> hello')
    expect(await lines(w.ann)).toEqual(nothing)
  })

  it('R1: the newest unread direct message alone, and none once read', async () => {
    const w = await world()
    await send(w.ben, w.dm, 'first')
    const newest = await send(w.ben, w.dm, 'second')
    expect((await lines(w.ann)).needsYou).toEqual(['direct second'])
    expect((await lines(w.ben)).needsYou).toEqual([])
    await call(w.ann, 'POST', url(w.dm, 'read'), { seq: newest.seq })
    expect((await lines(w.ann)).needsYou).toEqual([])
  })

  it('R1: nothing older than two weeks', async () => {
    const w = await filled()
    await db
      .update(messagingMessages)
      .set({
        createdAt: sql`${messagingMessages.createdAt} - make_interval(days => ${HOME_DAYS + 1}::int)`,
      })
      .where(eq(messagingMessages.tenantId, w.tenantId))
    expect(await lines(w.ann)).toEqual(nothing)
  })

  it('R1: at most fifty of a list, and hidden lines take none of the places', async () => {
    const w = await world()
    const first = await send(w.ann, w.open, 'promise 0')
    await w.found(w.ann, 'promise', w.open, first.id)
    const rows = await db
      .insert(messagingMessages)
      .values(
        Array.from({ length: HOME_ITEMS_MAX + 4 }, (_, i) => ({
          tenantId: w.tenantId,
          channelId: w.open,
          authorUserId: w.ann.id,
          clientId: crypto.randomUUID(),
          seq: 100 + i,
          rev: 100 + i,
          body: i < 3 ? '' : `promise ${i + 1}`,
          deletedAt: i < 3 ? new Date() : null,
          createdAt: new Date(Date.now() + i * 1000),
        }))
      )
      .returning()
    for (const row of rows) await w.found(w.ann, 'promise', w.open, row.id)
    expect((await home(w.ann)).promised).toHaveLength(HOME_ITEMS_MAX)
  })
})

describe('whose it is', () => {
  it('R2: nobody else has it, owners and admins included', async () => {
    const w = await filled()
    for (const who of [w.owner, w.admin, w.cat]) expect(await lines(who)).toEqual(nothing)
    expect((await lines(w.ben)).promised).toEqual([])
    expect((await settle(w.owner, 'promise', w.promise.id)).status).toBe(404)
    expect((await settle(w.cat, 'promise', w.promise.id)).status).toBe(404)
  })

  it('R2: a visiting platform admin and a signed-out caller get none', async () => {
    const w = await filled()
    const visiting = await person(w.tenantId, 'support', true)
    expect((await call(visiting, 'GET', `${API}/home`)).status).toBe(403)
    expect((await settle(visiting, 'mention', w.mention.id)).status).toBe(403)
    expect((await call({ ...w.ann, headers: {} }, 'GET', `${API}/home`)).status).toBe(401)
  })

  it('R2: a guest has no Home', async () => {
    const w = await filled()
    const user = await createTestUser(db)
    await db.insert(tenantUsers).values({ tenantId: w.tenantId, userId: user.id, role: GUEST_ROLE })
    const headers = sessionCookieHeader(await createTestSession(db, user.id, w.tenantId))
    const guest = { id: user.id, name: user.name, headers }
    expect((await call(guest, 'GET', `${API}/home`)).status).toBe(403)
    expect((await settle(guest, 'mention', w.mention.id)).status).toBe(403)
  })

  it('R2: another workspace sees nothing of it', async () => {
    const w = await filled()
    const other = await world()
    expect(await lines(other.ann)).toEqual(nothing)
    expect((await settle(other.ann, 'mention', w.mention.id)).status).toBe(404)
  })

  it('R2: leaving a conversation takes its lines away at once', async () => {
    const w = await filled()
    await leave(w.closed, w.ann)
    await leave(w.open, w.ann)
    expect(await lines(w.ann)).toEqual({ needsYou: ['direct lunch?'], promised: [], waiting: [] })
  })

  it('R2: a deleted message goes', async () => {
    const w = await filled()
    for (const [who, channelId, id] of [
      [w.ann, w.closed, w.promise.id],
      [w.ben, w.closed, w.asked.id],
      [w.ben, w.open, w.mention.id],
    ] as const)
      expect((await call(who, 'DELETE', url(channelId, `messages/${id}`))).status).toBe(200)
    expect(await lines(w.ann)).toEqual({
      needsYou: ['direct lunch?'],
      promised: [],
      waiting: ['waiting who has the key?'],
    })
  })

  it('R2: nothing by someone they blocked', async () => {
    const w = await filled()
    expect((await call(w.ann, 'PUT', `${API}/blocks/${w.ben.id}`)).status).toBeLessThan(300)
    expect(await lines(w.ann)).toEqual({
      needsYou: [],
      promised: ['promise I will move it'],
      waiting: ['waiting who has the key?'],
    })
  })

  it('R5: turned off, only what needs no reading is left', async () => {
    const w = await filled()
    await db
      .insert(messagingOwnNoticing)
      .values({ tenantId: w.tenantId, userId: w.ann.id, home: false })
    expect((await home(w.ann)).reading).toBe(false)
    expect(await lines(w.ann)).toEqual({
      needsYou: ['direct lunch?', `mention @${w.ann.name} look`],
      promised: [],
      waiting: [],
    })
  })
})

describe('done with it', () => {
  it('R1: a line goes and comes back, and only their own tabs are told', async () => {
    const w = await filled()
    const before = await lines(w.ann)
    const direct = (await home(w.ann)).needsYou[0]?.messageId ?? ''
    const all = [
      ['promise', w.promise.id],
      ['waiting', w.waiting.id],
      ['asked', w.asked.id],
      ['mention', w.mention.id],
      ['direct', direct],
    ] as const
    const env = createTestEnv()
    for (const [kind, id] of all)
      expect((await settle(w.ann, kind, id, true, env)).status).toBe(204)
    await vi.waitFor(() => expect(told(env, MESSAGING_HOME_ENTITY)).toEqual(ids(w.ann)))
    expect(await lines(w.ann)).toEqual(nothing)
    for (const [kind, id] of all) expect((await settle(w.ann, kind, id, false)).status).toBe(204)
    expect(await lines(w.ann)).toEqual(before)
  })

  it('R1: done with a question, it does not come back as a mention', async () => {
    const w = await world()
    const named = await send(w.ben, w.open, at(w.ann, 'can you?'))
    await w.found(w.ann, 'asked', w.open, named.id)
    expect((await settle(w.ann, 'asked', named.id)).status).toBe(204)
    expect(await lines(w.ann)).toEqual(nothing)
  })

  it('R1: done with the newest direct message does not bring up the one before', async () => {
    const w = await world()
    await send(w.ben, w.dm, 'first')
    const newest = await send(w.ben, w.dm, 'second')
    await settle(w.ann, 'direct', newest.id)
    expect((await lines(w.ann)).needsYou).toEqual([])
  })

  it('R1: what reading makes needs its line, and the message has to be theirs to see', async () => {
    const w = await world()
    const hidden = await send(w.ann, w.closed, 'private')
    const seen = await send(w.ann, w.open, 'public')
    expect((await settle(w.ann, 'promise', seen.id)).status).toBe(404)
    expect((await settle(w.cat, 'mention', hidden.id)).status).toBe(404)
    expect((await settle(w.ann, 'mention', crypto.randomUUID())).status).toBe(404)
  })

  it('R1: a line a later reading settled is gone', async () => {
    const w = await filled()
    await db
      .update(messagingHomeItems)
      .set({ settledAt: new Date() })
      .where(eq(messagingHomeItems.userId, w.ann.id))
    expect(await lines(w.ann)).toMatchObject({ promised: [], waiting: [] })
  })
})
