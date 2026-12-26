/** Owners reading Ask Echo: who may, what is kept, from when, and that members are told. */
import { allTables } from '@rocketflare/kit-sdk/db'
import { createTestEnv, json, setupTestDatabase, stubs } from '@rocketflare/kit-testkit/integration'
import { channelSchema } from '@rocketflare/shared/channels/index'
import {
  echoOversightSchema,
  echoRecordPageSchema,
  echoRecordPeopleSchema,
} from '@rocketflare/shared/echo-oversight/index'
import { MESSAGING_CHANNELS_ENTITY } from '@rocketflare/shared/messaging/index'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { messagingEchoRecords } from '@/messaging/db/schema'
import { ECHO_SAYS } from '@/messaging/server/echo/reply'
import { conversation, type Person, told } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const { person, workspace, channel, send, call, post, page, url } = conversation(db)
const { answer } = echoRuns(db)
type Env = ReturnType<typeof createTestEnv>
const API = '/api/messaging/echo-oversight'
const MINE = '/api/messaging/direct-messages/echo'

const openChannel = async (who: Person) =>
  channelSchema.parse(await json(await call(who, 'POST', MINE)))
const open = async (who: Person) => (await openChannel(who)).id
const turn = (who: Person, on: boolean, env: Env = createTestEnv()) =>
  call(who, 'PUT', API, { on }, env)
const people = async (who: Person) =>
  echoRecordPeopleSchema.parse(await json(await call(who, 'GET', `${API}/people`))).items
const record = async (who: Person, of: Person, query = '') =>
  echoRecordPageSchema.parse(await json(await call(who, 'GET', `${API}/people/${of.id}${query}`)))
const words = async (who: Person, of: Person) =>
  (await record(who, of)).items.map(t => t.entries.map(e => [e.kind, e.body]))
const rowsOf = (tenantId: string) =>
  db.select().from(messagingEchoRecords).where(eq(messagingEchoRecords.tenantId, tenantId))

async function ask(tenantId: string, who: Person, channelId: string, body: string, says: string) {
  const env = createTestEnv()
  const question = await send(who, channelId, body, undefined, env)
  await answer(env, tenantId, [submit({ text: says })])
  return question
}

describe('R1: owners read what members ask Echo', () => {
  it('R1: is off until turned on, then holds the question and the answer as written', async () => {
    const w = await workspace()
    const off = echoOversightSchema.parse(await json(await call(w.owner, 'GET', API)))
    expect(off).toEqual({ on: false, since: null, by: null, notice: true })
    const on = echoOversightSchema.parse(await json(await turn(w.owner, true)))
    expect(on).toMatchObject({ on: true, by: w.owner.name })
    expect(on.since).toBeInstanceOf(Date)

    const mine = await open(w.ann)
    await ask(w.tenantId, w.ann, mine, `Is *bold* fine, <@${w.ben.id}>?`, 'It flies on Friday.')
    const [first] = await people(w.owner)
    expect(first).toMatchObject({ person: { id: w.ann.id }, questions: 1 })
    const read = await record(w.owner, w.ann)
    expect(read.person).toMatchObject({ id: w.ann.id, name: w.ann.name })
    expect(read.items[0]?.entries[0]?.mentions).toEqual([{ id: w.ben.id, name: w.ben.name }])
    expect(await words(w.owner, w.ann)).toEqual([
      [
        ['question', `Is *bold* fine, <@${w.ben.id}>?`],
        ['answer', 'It flies on Friday.'],
      ],
    ])
  })

  it('R1: an edit is kept beside the question, and a reason instead of an answer', async () => {
    const w = await workspace()
    await turn(w.owner, true)
    const mine = await open(w.ann)
    const { id } = await ask(w.tenantId, w.ann, mine, 'first words', 'Yes.')
    expect(
      (await call(w.ann, 'PATCH', url(mine, `messages/${id}`), { body: 'other words' })).status
    ).toBe(200)
    expect(await words(w.owner, w.ann)).toEqual([
      [
        ['question', 'first words'],
        ['answer', 'Yes.'],
        ['edit', 'other words'],
      ],
    ])
  })

  it('R1: a follow-up is in its thread, the last to start is first, and pages are cut by thread', async () => {
    const w = await workspace()
    await turn(w.owner, true)
    const mine = await open(w.ann)
    const one = await send(w.ann, mine, 'one')
    await send(w.ann, mine, 'two')
    const all = async () => (await words(w.owner, w.ann)).map(t => t.map(([, text]) => text))
    expect(await all()).toEqual([['two'], ['one']])
    await send(w.ann, mine, 'one again', one.id)
    expect(await all()).toEqual([['two'], ['one', 'one again']])
    const second = await record(w.owner, w.ann, '?page=2&pageSize=1')
    expect(second.pagination.total).toBe(2)
    expect(second.items.map(t => t.entries.map(e => e.body))).toEqual([['one', 'one again']])
  })

  it('R1: keeps nothing said anywhere else, @echo included', async () => {
    const w = await workspace()
    await turn(w.owner, true)
    const general = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
    const dm = await channel(w.tenantId, 'dm', [w.ann, w.ben], w.ann)
    await ask(w.tenantId, w.ann, general, '<@echo> in the open', 'Here.')
    await send(w.ann, dm, 'just between us')
    expect(await rowsOf(w.tenantId)).toEqual([])
  })
})

describe('R2: owners only', () => {
  it('R2: admins, members, visitors, platform admins and other workspaces are refused', async () => {
    const w = await workspace()
    await turn(w.owner, true)
    await send(w.ann, await open(w.ann), 'mine alone')
    const refused = [
      w.admin,
      w.ann,
      await person(w.tenantId, 'support', true),
      await person(w.tenantId, null, true),
      await person(w.tenantId, 'admin', true),
    ]
    for (const who of refused)
      for (const res of [
        await call(who, 'GET', API),
        await turn(who, false),
        await call(who, 'GET', `${API}/people`),
        await call(who, 'GET', `${API}/people/${w.ann.id}`),
      ]) {
        expect(res.status).toBe(403)
        expect(JSON.stringify(await json(res))).not.toContain('mine alone')
      }

    const elsewhere = await workspace()
    expect(await people(elsewhere.owner)).toEqual([])
    expect(await record(elsewhere.owner, w.ann)).toMatchObject({ person: null, items: [] })
    expect((await turn(elsewhere.owner, false)).status).toBe(200)
    expect(await rowsOf(w.tenantId)).toHaveLength(1)
  })

  it('R2: the conversation itself stays closed to the owner', async () => {
    const w = await workspace()
    await turn(w.owner, true)
    const mine = await open(w.ann)
    await send(w.ann, mine, 'mine alone')
    expect((await call(w.owner, 'GET', url(mine))).status).toBe(404)
  })
})

describe('R3: told, and new messages only', () => {
  it('R3: nothing asked before is kept, nor its edit, nor an answer still on its way', async () => {
    const w = await workspace()
    const mine = await open(w.ann)
    const env = createTestEnv()
    const before = await send(w.ann, mine, 'before', undefined, env)
    await turn(w.owner, true)
    await answer(env, w.tenantId, [submit({ text: 'About before.' })])
    await call(w.ann, 'PATCH', url(mine, `messages/${before.id}`), { body: 'before, changed' })
    expect(await rowsOf(w.tenantId)).toEqual([])
    await send(w.ann, mine, 'after')
    expect(await words(w.owner, w.ann)).toEqual([[['question', 'after']]])
  })

  it('R3: every other member is emailed once, and open tabs are told', async () => {
    const w = await workspace()
    const env = createTestEnv()
    await turn(w.owner, true, env)
    await turn(w.owner, true, env)
    const { emailOutbox, users, tenantUsers } = allTables(db)
    const sent = await db.select().from(emailOutbox).where(eq(emailOutbox.tenantId, w.tenantId))
    const members = await db
      .select({ id: users.id, email: users.email })
      .from(tenantUsers)
      .innerJoin(users, eq(users.id, tenantUsers.userId))
      .where(eq(tenantUsers.tenantId, w.tenantId))
    expect(sent.map(e => e.recipient).sort()).toEqual(
      members
        .filter(m => m.id !== w.owner.id)
        .map(m => m.email)
        .sort()
    )
    expect(sent[0]?.subject).toMatch(/can now read what you ask Echo/)
    expect(
      stubs(env).queue.messages.filter(m => (m.body as { type: string }).type === 'email.send')
    ).toHaveLength(sent.length)
    expect(told(env, MESSAGING_CHANNELS_ENTITY)).toEqual(['everyone'])
  })

  it('R3: the conversation says so while it is on, and no other does', async () => {
    const w = await workspace()
    const general = await channel(w.tenantId, 'public', [w.ann], w.ann)
    const view = async (id: string) =>
      channelSchema.parse(await json(await call(w.ann, 'GET', `/api/messaging/channels/${id}`)))
    const mine = await openChannel(w.ann)
    expect(mine.ownersRead).toBeUndefined()
    await turn(w.owner, true)
    expect((await openChannel(w.ann)).ownersRead).toBe(true)
    expect((await view(mine.id)).ownersRead).toBe(true)
    expect((await view(general)).ownersRead).toBeUndefined()
    await turn(w.owner, false)
    expect((await view(mine.id)).ownersRead).toBeUndefined()
  })

  it('the line can be hidden and shown again, with the records and the date as they were', async () => {
    const w = await workspace()
    const first = echoOversightSchema.parse(await json(await turn(w.owner, true)))
    const mine = await open(w.ann)
    await send(w.ann, mine, 'kept')
    const env = createTestEnv()
    const set = (who: Person, notice: boolean) => call(who, 'PUT', API, { on: true, notice }, env)
    expect((await set(w.admin, false)).status).toBe(403)
    expect(await json(await set(w.owner, false))).toMatchObject({ on: true, notice: false })
    expect((await openChannel(w.ann)).ownersRead).toBeUndefined()
    expect(told(env, MESSAGING_CHANNELS_ENTITY)).toEqual(['everyone'])
    expect(stubs(env).queue.messages).toEqual([])
    expect(echoOversightSchema.parse(await json(await set(w.owner, true)))).toEqual(first)
    expect((await openChannel(w.ann)).ownersRead).toBe(true)
    expect(await rowsOf(w.tenantId)).toHaveLength(1)
  })

  it('R3: what the member deletes or clears stays with the owner', async () => {
    const w = await workspace()
    await turn(w.owner, true)
    const mine = await open(w.ann)
    const { id } = await ask(w.tenantId, w.ann, mine, 'to delete', 'One.')
    await call(w.ann, 'DELETE', url(mine, `messages/${id}`))
    await ask(w.tenantId, w.ann, mine, 'to clear', 'Two.')
    expect((await call(w.ann, 'POST', `${MINE}/clear`)).status).toBe(204)
    expect((await page(w.ann, mine)).items).toEqual([])
    expect((await words(w.owner, w.ann)).flat().map(([, text]) => text)).toEqual([
      'to clear',
      'Two.',
      'to delete',
      'One.',
    ])
  })

  it('R3: turning it off deletes every record, and on again starts from nothing', async () => {
    const w = await workspace()
    await turn(w.owner, true)
    const mine = await open(w.ann)
    const env = createTestEnv()
    await send(w.ann, mine, 'recorded', undefined, env)
    await turn(w.owner, false)
    expect(await rowsOf(w.tenantId)).toEqual([])
    await turn(w.owner, true)
    await answer(env, w.tenantId, [submit()])
    expect(await rowsOf(w.tenantId)).toEqual([])
  })

  it('R3: a send and turning it off at once leave no record behind, and the send succeeds', async () => {
    const w = await workspace()
    const mine = await open(w.ann)
    for (let i = 0; i < 5; i++) {
      await turn(w.owner, true)
      const [sent, off] = await Promise.all([
        post(w.ann, mine, `at once ${i}`),
        turn(w.owner, false),
      ])
      expect([sent.status, off.status]).toEqual([201, 200])
      expect(await rowsOf(w.tenantId)).toEqual([])
    }
  })
})

it('R1: a question Echo cannot answer keeps the reason it gave', async () => {
  const w = await workspace()
  await turn(w.owner, true)
  const mine = await open(w.ann)
  const env = createTestEnv()
  await send(w.ann, mine, 'anything', undefined, env)
  await db
    .insert(allTables(db).domainSettings)
    .values({ tenantId: w.tenantId, domain: 'ask-echo', enabled: false })
  await answer(env, w.tenantId, [submit()])
  expect((await words(w.owner, w.ann)).flat()).toContainEqual(['answer', ECHO_SAYS.off])
})
