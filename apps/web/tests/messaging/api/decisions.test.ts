/**
 * A channel's decisions (`@rocketflare/shared/decisions`): who reads the list, who changes it, and what is
 * never in it. What Echo would suggest is written here by hand. A test's name starts with the rule it proves.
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
import {
  type Decision,
  decisionListSchema,
  decisionMarksSchema,
  decisionSchema,
  messagingDecisionsEntity,
} from '@rocketflare/shared/decisions/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { messagingDecisions, messagingMessages, messagingNoticing } from '@/messaging/db/schema'
import { conversation, ids, type Person, told } from './conversation'

const db = setupTestDatabase()
const { workspace, person, channel, join, leave, send, call, url } = conversation(db)
const API = '/api/messaging'

async function world() {
  const w = await workspace()
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
  const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
  const dm = await channel(w.tenantId, 'dm', [w.ann, w.ben])
  const user = await createTestUser(db)
  await db.insert(tenantUsers).values({ tenantId: w.tenantId, userId: user.id, role: GUEST_ROLE })
  const headers = sessionCookieHeader(await createTestSession(db, user.id, w.tenantId))
  const guest: Person = { id: user.id, name: user.name, headers }
  await join(w.tenantId, closed, guest)
  /** What Echo would have noticed. */
  const suggest = async (channelId: string, messageId: string, replacesId?: string) => {
    const [row] = await db
      .insert(messagingDecisions)
      .values({
        tenantId: w.tenantId,
        channelId,
        messageId,
        replacesId,
        state: 'suggested',
        decidedAt: new Date(),
      })
      .returning()
    return row?.id ?? ''
  }
  return { ...w, open, closed, dm, guest, suggest }
}

const list = (who: Person, channelId: string, query = '') =>
  call(who, 'GET', `${url(channelId, 'decisions')}${query}`)
async function read(who: Person, channelId: string, query = '') {
  const res = await list(who, channelId, query)
  expect(res.status).toBe(200)
  return decisionListSchema.parse(await json(res))
}
const suggestions = (who: Person, channelId: string) => read(who, channelId, '?state=suggested')
const post = (who: Person, channelId: string, body: object, env = createTestEnv()) =>
  call(who, 'POST', url(channelId, 'decisions'), body, env)
async function record(who: Person, channelId: string, body: object): Promise<Decision> {
  const res = await post(who, channelId, body)
  expect(res.status).toBe(201)
  return decisionSchema.parse(await json(res))
}
const change = (who: Person, channelId: string, id: string, body: object) =>
  call(who, 'PATCH', url(channelId, `decisions/${id}`), body)
const remove = (who: Person, channelId: string, id: string) =>
  call(who, 'DELETE', url(channelId, `decisions/${id}`))
const texts = (page: { items: Decision[] }) => page.items.map(one => one.message.text)

describe('a channel’s decisions', () => {
  it('R3: recorded by hand, newest message first, with who and the words', async () => {
    const w = await world()
    const first = await send(w.ben, w.open, 'we go with blue')
    const second = await send(w.ann, w.open, 'launch is Monday')
    const later = await record(w.ann, w.open, { messageId: second.id })
    const earlier = await record(w.ben, w.open, { messageId: first.id, words: ' Blue ' })
    expect(earlier).toMatchObject({
      state: 'recorded',
      words: 'Blue',
      recordedBy: { id: w.ben.id },
      message: { text: 'we go with blue', author: { id: w.ben.id } },
      replaces: null,
      replaced: false,
    })
    // Read by someone who has not joined a public channel.
    const page = await read(w.cat, w.open)
    expect(page.items.map(one => one.id)).toEqual([later.id, earlier.id])
    expect(page.pagination.total).toBe(2)
  })

  it('R3: one message is one decision', async () => {
    const w = await world()
    const message = await send(w.ann, w.open, 'we go with blue')
    const first = await record(w.ann, w.open, { messageId: message.id })
    const again = await record(w.ben, w.open, { messageId: message.id, words: 'other' })
    expect(again).toEqual(first)
    expect((await read(w.ann, w.open)).pagination.total).toBe(1)
  })

  it('R3: a suggestion is apart until someone says yes, and keeps the guess unless told', async () => {
    const w = await world()
    const old = await send(w.ann, w.open, 'we ship on Fridays')
    const before = await record(w.ann, w.open, { messageId: old.id })
    const next = await send(w.ben, w.open, 'we ship on Tuesdays')
    const last = await send(w.ben, w.open, 'we ship daily')
    await w.suggest(w.open, next.id, before.id)
    await w.suggest(w.open, last.id, before.id)
    expect(texts(await read(w.ann, w.open))).toEqual(['we ship on Fridays'])
    const offered = await suggestions(w.ann, w.open)
    expect(offered.pagination.total).toBe(2)
    expect(offered.items[0]?.replaces).toEqual({ id: before.id, text: 'we ship on Fridays' })
    const kept = await record(w.ann, w.open, { messageId: next.id })
    expect(kept.replaces?.id).toBe(before.id)
    const plain = await record(w.ann, w.open, { messageId: last.id, replacesId: null })
    expect(plain.replaces).toBeNull()
    expect((await suggestions(w.ann, w.open)).pagination.total).toBe(0)
    expect((await read(w.ann, w.open)).items.find(one => one.id === before.id)?.replaced).toBe(true)
  })

  it('R3: what is replaced is a recorded decision of the channel, and never makes a circle', async () => {
    const w = await world()
    const said = async (body: string, channelId = w.open) => (await send(w.ann, channelId, body)).id
    const a = await record(w.ann, w.open, { messageId: await said('a') })
    const b = await record(w.ann, w.open, { messageId: await said('b'), replacesId: a.id })
    const c = await record(w.ann, w.open, { messageId: await said('c'), replacesId: b.id })
    const elsewhere = await record(w.ann, w.closed, { messageId: await said('z', w.closed) })
    const suggested = await w.suggest(w.open, await said('s'))
    for (const replacesId of [a.id, c.id, elsewhere.id, suggested, crypto.randomUUID()])
      expect((await change(w.ann, w.open, a.id, { replacesId })).status).toBe(400)
    const res = await change(w.ben, w.open, c.id, { replacesId: a.id, words: 'C' })
    expect(decisionSchema.parse(await json(res))).toMatchObject({
      words: 'C',
      replaces: { id: a.id, text: 'a' },
    })
    // Gone, the earlier one is named no more.
    expect((await remove(w.ann, w.open, a.id)).status).toBe(204)
    const page = await read(w.ann, w.open)
    expect(page.items.map(one => one.replaces)).toEqual([null, null])
  })

  it('R3: removed, it is dismissed with its words cleared, and recording brings it back', async () => {
    const w = await world()
    const message = await send(w.ann, w.open, 'we go with blue')
    const made = await record(w.ann, w.open, { messageId: message.id, words: 'Blue' })
    expect((await remove(w.ben, w.open, made.id)).status).toBe(204)
    expect((await read(w.ann, w.open)).pagination.total).toBe(0)
    expect((await suggestions(w.ann, w.open)).pagination.total).toBe(0)
    const [row] = await db
      .select()
      .from(messagingDecisions)
      .where(eq(messagingDecisions.id, made.id))
    expect(row).toMatchObject({ state: 'dismissed', words: null, replacesId: null })
    expect((await remove(w.ben, w.open, made.id)).status).toBe(404)
    expect((await change(w.ben, w.open, made.id, { words: 'x' })).status).toBe(404)
    const back = await record(w.ben, w.open, { messageId: message.id })
    expect(back).toMatchObject({ id: made.id, words: null, recordedBy: { id: w.ben.id } })
  })

  it('R3: only a person’s own message that is still there', async () => {
    const w = await world()
    const question = await send(w.ann, w.open, 'what?')
    const [echo] = await db
      .insert(messagingMessages)
      .values({
        tenantId: w.tenantId,
        channelId: w.open,
        clientId: crypto.randomUUID(),
        seq: 50,
        rev: 50,
        body: 'This.',
        echoState: 'answered',
        echoQuestionId: question.id,
      })
      .returning()
    const gone = await send(w.ann, w.open, 'never mind')
    await record(w.ann, w.open, { messageId: gone.id })
    await call(w.ann, 'DELETE', url(w.open, `messages/${gone.id}`))
    expect(await read(w.ann, w.open)).toMatchObject({ items: [], pagination: { total: 0 } })
    const other = await send(w.ann, w.closed, 'elsewhere')
    for (const messageId of [echo?.id, gone.id, other.id, crypto.randomUUID()])
      expect((await post(w.ann, w.open, { messageId })).status).toBe(404)
  })

  it('R3: a direct message has no list', async () => {
    const w = await world()
    const message = await send(w.ann, w.dm, 'agreed')
    for (const res of [
      await list(w.ann, w.dm),
      await post(w.ann, w.dm, { messageId: message.id }),
    ]) {
      expect(res.status).toBe(409)
      expect(await json(res)).toMatchObject({ code: 'no_decisions_here' })
    }
    expect((await list(w.owner, w.dm)).status).toBe(404)
  })

  it('R3: a private channel’s are its members’ alone, owners and admins included', async () => {
    const w = await world()
    const message = await send(w.ann, w.closed, 'secret plan')
    const made = await record(w.ann, w.closed, { messageId: message.id })
    const visiting = await person(w.tenantId, 'support', true)
    for (const who of [w.owner, w.admin, w.cat, visiting]) {
      expect((await list(who, w.closed)).status).toBeGreaterThanOrEqual(403)
      expect((await remove(who, w.closed, made.id)).status).toBeGreaterThanOrEqual(403)
    }
    await leave(w.closed, w.ben)
    expect((await list(w.ben, w.closed)).status).toBe(404)
  })

  it('R3: a guest reads the recorded ones of their channel, and nothing more', async () => {
    const w = await world()
    const message = await send(w.ann, w.closed, 'agreed')
    const made = await record(w.ann, w.closed, { messageId: message.id })
    await w.suggest(w.closed, (await send(w.ann, w.closed, 'maybe')).id)
    expect(texts(await read(w.guest, w.closed))).toEqual(['agreed'])
    expect(await suggestions(w.guest, w.closed)).toMatchObject({
      items: [],
      pagination: { total: 0 },
    })
    expect((await post(w.guest, w.closed, { messageId: message.id })).status).toBe(403)
    expect((await change(w.guest, w.closed, made.id, { words: 'x' })).status).toBe(403)
    expect((await remove(w.guest, w.closed, made.id)).status).toBe(403)
    expect((await list(w.guest, w.open)).status).toBe(404)
  })

  it('R3: recording needs joining the channel', async () => {
    const w = await world()
    const message = await send(w.ann, w.open, 'agreed')
    expect((await post(w.cat, w.open, { messageId: message.id })).status).toBe(403)
  })

  it('R3: a blocked author’s is left out, from the count too', async () => {
    const w = await world()
    const theirs = await send(w.ben, w.open, 'from ben')
    const mine = await send(w.ann, w.open, 'from ann')
    const first = await record(w.ben, w.open, { messageId: theirs.id })
    await record(w.ann, w.open, { messageId: mine.id, replacesId: first.id })
    await w.suggest(w.open, (await send(w.ben, w.open, 'maybe')).id)
    await call(w.ann, 'PUT', `${API}/blocks/${w.ben.id}`)
    const page = await read(w.ann, w.open)
    expect(texts(page)).toEqual(['from ann'])
    expect(page.pagination.total).toBe(1)
    expect(page.items[0]?.replaces).toBeNull()
    expect((await suggestions(w.ann, w.open)).pagination.total).toBe(0)
    expect((await remove(w.ann, w.open, first.id)).status).toBe(404)
  })

  it('R5: switched off for the workspace, no suggestions, and recording still works', async () => {
    const w = await world()
    const message = await send(w.ann, w.open, 'agreed')
    await w.suggest(w.open, message.id)
    await db.insert(messagingNoticing).values({ tenantId: w.tenantId, decisions: false })
    expect(await suggestions(w.ann, w.open)).toMatchObject({ items: [], pagination: { total: 0 } })
    await record(w.ann, w.open, { messageId: message.id })
    expect((await read(w.ann, w.open)).pagination.total).toBe(1)
  })

  it('R3: another workspace reads and changes nothing', async () => {
    const w = await world()
    const other = await world()
    const message = await send(w.ann, w.open, 'agreed')
    const made = await record(w.ann, w.open, { messageId: message.id })
    expect((await list(other.owner, w.open)).status).toBe(404)
    expect((await post(other.ann, w.open, { messageId: message.id })).status).toBe(404)
    expect((await post(other.ann, other.open, { messageId: message.id })).status).toBe(404)
    expect((await change(other.ann, other.open, made.id, { words: 'x' })).status).toBe(404)
    expect((await remove(other.ann, other.open, made.id)).status).toBe(404)
  })

  it('R3: a private channel’s change is told to its people by name alone', async () => {
    const w = await world()
    const message = await send(w.ann, w.closed, 'agreed')
    const env = createTestEnv()
    await post(w.ann, w.closed, { messageId: message.id }, env)
    await vi.waitFor(() =>
      expect(told(env, messagingDecisionsEntity(w.closed))).toEqual(ids(w.ann, w.ben, w.guest))
    )
  })
})

describe('a decision for one occasion', () => {
  const dayFromNow = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

  it('keeps Echo’s guess of its last day, unless whoever records it says another or none', async () => {
    const w = await world()
    for (const [lastDay, expected] of [
      [undefined, '2099-01-01'],
      ['2099-02-02', '2099-02-02'],
      [null, null],
    ] as const) {
      const message = await send(w.ann, w.open, 'the pub on Friday')
      const id = await w.suggest(w.open, message.id)
      await db
        .update(messagingDecisions)
        .set({ lastDay: '2099-01-01' })
        .where(eq(messagingDecisions.id, id))
      const made = await record(w.ann, w.open, { messageId: message.id, lastDay })
      expect(made).toMatchObject({ lastDay: expected, over: false })
    }
  })

  it('is over once that day has ended everywhere, and stays in the list', async () => {
    const w = await world()
    const message = await send(w.ann, w.open, 'the pub on Friday')
    const made = await record(w.ann, w.open, { messageId: message.id, lastDay: dayFromNow(-2) })
    expect(made.over).toBe(true)
    expect((await read(w.ann, w.open)).items).toMatchObject([{ id: made.id, over: true }])
    const changed = await change(w.ann, w.open, made.id, { lastDay: dayFromNow(0) })
    expect(await json(changed)).toMatchObject({ over: false })
    expect(await json(await change(w.ann, w.open, made.id, { lastDay: null }))).toMatchObject({
      lastDay: null,
      over: false,
    })
    expect((await change(w.ann, w.open, made.id, { lastDay: 'Friday' })).status).toBe(400)
  })

  it('the list of what holds leaves out those over or replaced, and counts without them', async () => {
    const w = await world()
    const make = async (extra: object = {}) => {
      const message = await send(w.ann, w.open, 'the pub on Friday')
      return (await record(w.ann, w.open, { messageId: message.id, ...extra })).id
    }
    const first = await make()
    await make({ lastDay: dayFromNow(-2) })
    const now = await make({ replacesId: first })
    const held = await read(w.ann, w.open, '?state=holding')
    expect(held.items.map(one => one.id)).toEqual([now])
    expect(held.pagination.total).toBe(1)
    expect((await read(w.ann, w.open)).pagination.total).toBe(3)
    // With the later one gone, the first holds again.
    expect((await call(w.ann, 'DELETE', url(w.open, `decisions/${now}`))).status).toBe(204)
    expect((await read(w.ann, w.open, '?state=holding')).items.map(one => one.id)).toEqual([first])
  })
})

describe('which messages are decisions', () => {
  const marked = async (who: Person, channelId: string) => {
    const res = await call(who, 'GET', url(channelId, 'decisions/marks'))
    expect(res.status).toBe(200)
    return decisionMarksSchema.parse(await json(res)).items
  }

  it('marks the recorded ones, says which hold, and forgets one removed or deleted', async () => {
    const w = await world()
    const [first, second, guess, gone, past] = [
      await send(w.ann, w.open, 'launch is Monday'),
      await send(w.ann, w.open, 'launch is Tuesday'),
      await send(w.ann, w.open, 'maybe Wednesday'),
      await send(w.ann, w.open, 'we go with blue'),
      await send(w.ann, w.open, 'pub at five'),
    ]
    const old = await record(w.ann, w.open, { messageId: first.id })
    const now = await record(w.ann, w.open, { messageId: second.id, replacesId: old.id })
    await w.suggest(w.open, guess.id)
    const removed = await record(w.ann, w.open, { messageId: gone.id })
    const over = await record(w.ann, w.open, { messageId: past.id, lastDay: '2020-01-01' })
    await remove(w.ann, w.open, removed.id)
    const expected = [
      { id: over.id, messageId: past.id, holds: false },
      { id: now.id, messageId: second.id, holds: true },
      { id: old.id, messageId: first.id, holds: false },
    ]
    expect(await marked(w.ben, w.open)).toEqual(expected)
    // One alone, though it was replaced.
    expect((await read(w.ben, w.open, `?id=${old.id}`)).items.map(one => one.id)).toEqual([old.id])
    expect((await call(w.ann, 'DELETE', url(w.open, `messages/${second.id}`))).status).toBeLessThan(
      300
    )
    expect(await marked(w.ben, w.open)).toEqual([
      expected[0],
      { id: old.id, messageId: first.id, holds: true },
    ])
  })

  it('tells nobody who may not read the channel, and no other workspace', async () => {
    const w = await world()
    const other = await world()
    const message = await send(w.ann, w.closed, 'we go with blue')
    const made = await record(w.ann, w.closed, { messageId: message.id })
    for (const [who, channelId, status] of [
      [w.cat, w.closed, 404],
      [other.ann, w.closed, 404],
      [other.ann, w.open, 404],
      [w.ann, w.dm, 409],
    ] as const)
      expect((await call(who, 'GET', url(channelId, 'decisions/marks'))).status).toBe(status)
    // Its id says nothing in another channel.
    expect((await read(w.ann, w.open, `?id=${made.id}`)).items).toEqual([])
  })
})
