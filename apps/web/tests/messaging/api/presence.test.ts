/** Who is active and what they say they are doing: who sees it, who is told, and appearing offline. */

import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createTestEnv,
  createTestSession,
  createTestUser,
  json,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import {
  ACTIVE_MS,
  MESSAGING_PRESENCE_ENTITY,
  type Presence,
  presenceSchema,
  type SetStatus,
  STATUS_TEXT_MAX,
} from '@rocketflare/shared/presence/index'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { messagingPresence } from '@/messaging/db/schema'
import { conversation, ids, type Person, told, toldAnyone } from './conversation'

const db = setupTestDatabase()
const { person, workspace, channel, leave, call } = conversation(db)
const URL = '/api/messaging/presence'

let w: Awaited<ReturnType<typeof workspace>>
let env: ReturnType<typeof createTestEnv>
beforeEach(async () => {
  w = await workspace()
  env = createTestEnv()
})

const active = async (who: Person) =>
  expect((await call(who, 'POST', `${URL}/active`, undefined, env)).status).toBe(204)
const hide = (who: Person, hidden: boolean) => call(who, 'PUT', `${URL}/hidden`, { hidden }, env)
const say = (who: Person, status: SetStatus['status']) =>
  call(who, 'PUT', `${URL}/status`, { status }, env)
async function seen(who: Person): Promise<Presence> {
  const res = await call(who, 'GET', URL)
  expect(res.status).toBe(200)
  return presenceSchema.parse(await json(res))
}
const of = async (who: Person, whom: Person) =>
  (await seen(who)).items.find(one => one.userId === whom.id)
const row = async (who: Person) =>
  (await db.select().from(messagingPresence).where(eq(messagingPresence.userId, who.id)))[0]
const events = () =>
  stubs(env).hub.broadcasts.map(one => (one.args.at(-1) as { payload: object }).payload)
/** Nudges leave after the answer. */
const nudged = (n: number) => vi.waitFor(() => expect(stubs(env).hub.broadcasts).toHaveLength(n))

async function guest(): Promise<Person> {
  const user = await createTestUser(db)
  await db.insert(tenantUsers).values({ tenantId: w.tenantId, userId: user.id, role: GUEST_ROLE })
  const headers = sessionCookieHeader(await createTestSession(db, user.id, w.tenantId))
  return { id: user.id, name: user.name, headers }
}

describe('who is active', () => {
  it('everyone in the workspace sees it and is told, and nobody else', async () => {
    const other = await workspace()
    const visiting = await person(w.tenantId, 'support', true)
    await active(w.ann)
    const shown = await of(w.ben, w.ann)
    expect(shown?.activeFor).toBeGreaterThan(ACTIVE_MS - 60_000)
    expect(shown?.activeFor).toBeLessThanOrEqual(ACTIVE_MS)
    expect((await seen(other.ann)).items).toEqual([])
    await nudged(1)
    expect(toldAnyone(env)).toEqual(ids(w.owner, w.admin, w.ann, w.ben, w.cat))
    for (const [method, path] of [
      ['GET', URL],
      ['POST', `${URL}/active`],
    ] as const)
      expect((await call(visiting, method, path)).status).toBe(403)
    expect((await call({ ...w.ann, headers: {} }, 'GET', URL)).status).toBe(401)
  })

  it('is written and told once, however many tabs say so, and again when it runs low', async () => {
    await active(w.ann)
    await nudged(1)
    await active(w.ann)
    await active(w.ann)
    expect(stubs(env).hub.broadcasts).toHaveLength(1)
    await db
      .update(messagingPresence)
      .set({ activeUntil: new Date(Date.now() + 6 * 60_000) })
      .where(eq(messagingPresence.userId, w.ann.id))
    await active(w.ann)
    await nudged(2)
  })

  it('ends by itself', async () => {
    await active(w.ann)
    await db
      .update(messagingPresence)
      .set({ activeUntil: new Date(Date.now() - 1000) })
      .where(eq(messagingPresence.userId, w.ann.id))
    expect(await of(w.ben, w.ann)).toBeUndefined()
  })

  it('goes with the person when they leave the workspace', async () => {
    await active(w.ann)
    await db
      .delete(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, w.ann.id)))
    expect(await row(w.ann)).toBeUndefined()
  })
})

describe('appearing offline', () => {
  it('looks like being away to everyone, owners included, and no time is kept', async () => {
    await active(w.ann)
    await nudged(1)
    expect((await hide(w.ann, true)).status).toBe(200)
    await nudged(3)
    // The others are told what they are told of anyone away; her own tabs only to ask again.
    expect(events().slice(1)).toEqual([
      {
        entity: MESSAGING_PRESENCE_ENTITY,
        person: { userId: w.ann.id, activeFor: 0, status: null },
      },
      { entity: MESSAGING_PRESENCE_ENTITY },
    ])
    await active(w.ann)
    expect((await row(w.ann))?.activeUntil).toBeNull()
    for (const who of [w.ben, w.admin, w.owner]) expect(await of(who, w.ann)).toBeUndefined()
    expect((await seen(w.ann)).mine.hidden).toBe(true)
    expect(stubs(env).hub.broadcasts).toHaveLength(3)

    // A status is still shown, and says nothing of it.
    await say(w.ann, { text: 'Writing' })
    const shown = await of(w.ben, w.ann)
    expect(Object.keys(shown ?? {}).sort()).toEqual(['activeFor', 'status', 'userId'])
    expect(shown?.activeFor).toBe(0)

    await hide(w.ann, false)
    expect((await of(w.ben, w.ann))?.activeFor).toBeGreaterThan(0)
  })
})

describe('a status', () => {
  it('is shown until it ends or is cleared', async () => {
    const until = new Date(Date.now() + 3_600_000)
    const res = await say(w.ann, { emoji: '🍕', text: '  At \n lunch ', until })
    expect(res.status).toBe(200)
    const status = { emoji: '🍕', text: 'At lunch', until }
    expect((await seen(w.ann)).mine).toEqual({ hidden: false, status })
    expect(await of(w.ben, w.ann)).toEqual({ userId: w.ann.id, activeFor: 0, status })

    await db
      .update(messagingPresence)
      .set({ statusUntil: new Date(Date.now() - 1000) })
      .where(eq(messagingPresence.userId, w.ann.id))
    expect(await of(w.ben, w.ann)).toBeUndefined()
    expect((await seen(w.ann)).mine.status).toBeNull()

    await say(w.ann, { text: 'Back' })
    expect((await of(w.ben, w.ann))?.status).toEqual({ emoji: '💬', text: 'Back', until: null })
    await say(w.ann, null)
    expect(await of(w.ben, w.ann)).toBeUndefined()
  })

  it.each([
    ['nothing in it', { text: ' ' }],
    ['more than one emoji', { emoji: '🍕🍕', text: '' }],
    ['no emoji at all', { emoji: 'x', text: '' }],
    ['too much', { text: 'x'.repeat(STATUS_TEXT_MAX + 1) }],
    ['a time gone by', { text: 'x', until: new Date(Date.now() - 1000) }],
  ])('is refused with %s', async (_, status) => {
    expect((await say(w.ann, status)).status).toBe(400)
    expect(await row(w.ann)).toBeUndefined()
  })
})

describe('a guest', () => {
  it('sees and is told of the people they share a conversation with alone', async () => {
    const gus = await guest()
    const room = await channel(w.tenantId, 'private', [w.ann, gus])
    await active(w.ann)
    await active(w.ben)
    await say(w.ben, { text: 'Secret plans' })
    await active(gus)
    expect((await seen(gus)).items.map(one => one.userId).sort()).toEqual(ids(w.ann, gus))
    // The others see the guest.
    expect((await of(w.ben, gus))?.activeFor).toBeGreaterThan(0)
    await nudged(5)
    const about = (who: Person) =>
      stubs(env).hub.broadcasts.flatMap(({ args }) => {
        const { payload } = args.at(-1) as { payload: { person?: { userId: string } } }
        return payload.person?.userId === who.id ? [args[1]].flat() : []
      })
    expect(about(w.ann)).toContain(gus.id)
    expect(about(w.ben)).not.toContain(gus.id)
    expect(about(gus)).toEqual(expect.arrayContaining([w.ben.id, gus.id]))
    expect(told(env, MESSAGING_PRESENCE_ENTITY)).not.toContain('everyone')

    await leave(room, gus)
    expect((await seen(gus)).items.map(one => one.userId)).toEqual([gus.id])
  })
})
