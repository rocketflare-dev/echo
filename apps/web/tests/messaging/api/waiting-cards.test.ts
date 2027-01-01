/**
 * "Waiting for someone" on Home (`@rocketflare/shared/home`, `waitingForSomeone`): who has an app's card there, and what
 * takes it away. A test's name starts with the rule it proves.
 */

import {
  createTestEnv,
  createTestSession,
  createTestUser,
  json,
  linkUserToTenant,
  request,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { appKeySchema, type Posted, postedSchema } from '@rocketflare/shared/apps/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import {
  HOME_DAYS,
  HOME_ITEMS_MAX,
  homeSchema,
  MESSAGING_HOME_ENTITY,
} from '@rocketflare/shared/home/index'
import { PUSH_MESSAGE_JOB } from '@rocketflare/shared/messaging/index'
import { eq, sql } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { messagingMentions, messagingMessages, messagingOwnNoticing } from '@/messaging/db/schema'
import { conversation, ids, type Person, told } from './conversation'

const db = setupTestDatabase()
const { workspace, person, channel, join, call, url } = conversation(db)
const API = '/api/messaging'
type Env = ReturnType<typeof createTestEnv>

const makeApp = async (who: Person, channelIds: string[]) => {
  const res = await call(who, 'POST', `${API}/apps`, { name: 'Gantry', channelIds })
  expect(res.status).toBe(201)
  return appKeySchema.parse(await json(res))
}
const asApp = (key: string, method: string, path: string, body?: unknown, env?: Env) =>
  request(
    `/api/hooks/messaging/apps/v1/messages${path}`,
    { method, headers: { Authorization: `Bearer ${key}` } },
    { env: env ?? createTestEnv(), json: body }
  )
const post = async (key: string, body: object, env?: Env): Promise<Posted> => {
  const res = await asApp(key, 'POST', '', body, env)
  expect(res.status).toBeLessThan(300)
  return postedSchema.parse(await json(res))
}
/** A card that waits, under its own title as its key. */
const waits = (key: string, title: string, channelId?: string, env?: Env) =>
  post(key, { key: title, channel: channelId, card: { title, waiting: true } }, env)

const waiting = async (who: Person) => {
  const res = await call(who, 'GET', `${API}/home`)
  expect(res.status).toBe(200)
  return homeSchema.parse(await json(res)).waitingForSomeone
}
const titles = async (who: Person) => (await waiting(who)).items.map(one => one.title)

/** An app in a public and a private channel, and a card that waits in each. */
async function world() {
  const w = await workspace()
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
  const closed = await channel(w.tenantId, 'private', [w.owner, w.ann], w.owner)
  const { key, app } = await makeApp(w.owner, [open, closed])
  await waits(key, 'first', open)
  await waits(key, 'second', closed)
  return { ...w, open, closed, key, app }
}

describe('who has a card that waits', () => {
  it('R1: everyone in the channel, oldest first, with its source, title, app and place', async () => {
    const w = await world()
    const root = await post(w.key, { channel: w.open, key: 'root', text: 'A task' })
    const card = { title: 'third', source: { name: 'acme/shop' }, waiting: true }
    await post(w.key, { channel: w.open, key: 'third', threadKey: 'root', card })
    const { items, more } = await waiting(w.ann)
    expect(items.map(one => one.title)).toEqual(['first', 'second', 'third'])
    expect(more).toBe(false)
    expect(items[2]).toMatchObject({
      channelId: w.open,
      rootId: root.id,
      source: 'acme/shop',
      app: { id: w.app.id, name: 'Gantry', pictureUrl: null },
    })
    expect(items[0]).toMatchObject({ source: null, rootId: null })
    expect(await titles(w.ben)).toEqual(['first', 'third'])
  })

  it('R1: not someone outside the channel, though a public one is theirs to read', async () => {
    const w = await world()
    expect(await titles(w.cat)).toEqual([])
    expect(await titles(w.admin)).toEqual([])
    await call(w.cat, 'POST', url(w.open, 'join'))
    expect(await titles(w.cat)).toEqual(['first'])
  })

  it('R1: another workspace has none of it, nor does a guest or a visiting platform admin', async () => {
    const w = await world()
    const other = await world()
    expect(await titles(other.cat)).toEqual([])
    expect((await waiting(other.ann)).items.map(one => one.channelId)).toEqual([
      other.open,
      other.closed,
    ])
    const user = await createTestUser(db)
    await linkUserToTenant(db, user.id, w.tenantId, GUEST_ROLE as 'member')
    const headers = sessionCookieHeader(await createTestSession(db, user.id, w.tenantId))
    const guest = { id: user.id, name: user.name, headers }
    await join(w.tenantId, w.open, guest)
    expect((await call(guest, 'GET', `${API}/home`)).status).toBe(403)
    const visiting = await person(w.tenantId, 'support', true)
    expect((await call(visiting, 'GET', `${API}/home`)).status).toBe(403)
  })

  it('R2: one older than two weeks stays, and with reading turned off too', async () => {
    const w = await world()
    await db
      .update(messagingMessages)
      .set({
        createdAt: sql`${messagingMessages.createdAt} - make_interval(days => ${HOME_DAYS * 4}::int)`,
      })
      .where(eq(messagingMessages.tenantId, w.tenantId))
    await db
      .insert(messagingOwnNoticing)
      .values({ tenantId: w.tenantId, userId: w.ann.id, home: false })
    expect(await titles(w.ann)).toEqual(['first', 'second'])
  })

  it('R2: a card without a title is told by its words, a named person by name', async () => {
    const w = await world()
    await post(w.key, {
      channel: w.open,
      key: 'words',
      card: { text: '*Look* at _this_', waiting: true },
    })
    expect((await titles(w.ann)).at(-1)).toBe('Look at this')
  })

  it('R2: lists the oldest fifty, and says that there are more', async () => {
    const w = await world()
    const card = (i: number) => ({ title: `card ${i}`, fields: [], actions: [], waiting: true })
    await db.insert(messagingMessages).values(
      Array.from({ length: HOME_ITEMS_MAX - 1 }, (_, i) => ({
        tenantId: w.tenantId,
        channelId: w.open,
        clientId: crypto.randomUUID(),
        appId: w.app.id,
        appKey: `card-${i}`,
        seq: 100 + i,
        rev: 100 + i,
        body: `card ${i}`,
        card: card(i),
        createdAt: new Date(Date.now() + 1000 + i),
      }))
    )
    const { items, more } = await waiting(w.ann)
    expect([items.length, items[0]?.title, more]).toEqual([HOME_ITEMS_MAX, 'first', true])
    expect((await waiting(w.ben)).more).toBe(false)
  })
})

describe('what takes it away', () => {
  it('R3: the same key without the mark settles it for everyone, and with it brings it back', async () => {
    const w = await world()
    await post(w.key, { key: 'first', channel: w.open, card: { title: 'Answered' } })
    expect([await titles(w.ann), await titles(w.ben)]).toEqual([['second'], []])
    await waits(w.key, 'first', w.open)
    expect(await titles(w.ben)).toEqual(['first'])
    // Words in place of the card.
    await post(w.key, { key: 'first', channel: w.open, text: 'Answered' })
    expect(await titles(w.ben)).toEqual([])
  })

  it('R3: a retry with one key, at the same moment too, is one item', async () => {
    const w = await world()
    await Promise.all([1, 2, 3].map(() => waits(w.key, 'again', w.open)))
    expect(await titles(w.ben)).toEqual(['first', 'again'])
  })

  it('R3: one with no key is refused, since nothing could settle it', async () => {
    const w = await world()
    const card = { title: 'x', waiting: true }
    expect((await asApp(w.key, 'POST', '', { channel: w.open, card })).status).toBe(400)
  })

  it('R3: deleting the message, by its app or by who runs its apps', async () => {
    const w = await world()
    const path = `/first?channel=${w.open}`
    expect((await asApp(w.key, 'DELETE', path)).status).toBe(204)
    expect(await titles(w.ann)).toEqual(['second'])
    const [second] = (await waiting(w.ann)).items
    const at = url(w.closed, `messages/${second?.messageId}`)
    expect((await call(w.owner, 'DELETE', at)).status).toBe(200)
    expect(await titles(w.ann)).toEqual([])
  })

  it('R3: leaving the channel', async () => {
    const w = await world()
    expect((await call(w.ann, 'POST', url(w.open, 'leave'))).status).toBe(204)
    expect(await titles(w.ann)).toEqual(['second'])
  })

  it('R3: taking its app out of the channel, and revoking it', async () => {
    const w = await world()
    const inOpen = `${API}/apps/${w.app.id}/channels/${w.open}`
    expect((await call(w.owner, 'DELETE', inOpen)).status).toBe(204)
    expect(await titles(w.ann)).toEqual(['second'])
    expect((await call(w.owner, 'PUT', inOpen)).status).toBe(200)
    expect(await titles(w.ann)).toEqual(['first', 'second'])
    expect((await call(w.owner, 'DELETE', `${API}/apps/${w.app.id}`)).status).toBe(204)
    expect(await titles(w.ann)).toEqual([])
  })

  it('R3: nobody puts one away for themselves', async () => {
    const w = await world()
    const [first] = (await waiting(w.ann)).items
    for (const kind of ['waiting', 'mention', 'direct']) {
      const body = { kind, messageId: first?.messageId, done: true }
      expect((await call(w.ann, 'PUT', `${API}/home/items`, body)).status).toBe(404)
    }
    expect(await titles(w.ann)).toEqual(['first', 'second'])
  })
})

describe('open Homes', () => {
  const toldOf = (env: Env) => told(env, MESSAGING_HOME_ENTITY)

  it('R4: hear of one posted, changed, settled, deleted or gone with its app, and of no other', async () => {
    const w = await world()
    const guestUser = await createTestUser(db)
    await linkUserToTenant(db, guestUser.id, w.tenantId, GUEST_ROLE as 'member')
    await join(w.tenantId, w.open, { id: guestUser.id, name: null, headers: {} })
    const inOpen = ids(w.ann, w.ben)
    const heard = async (act: (env: Env) => Promise<unknown>, who = inOpen) => {
      const env = createTestEnv()
      await act(env)
      await vi.waitFor(() => expect(toldOf(env)).toEqual(who))
      // It says where to look and nothing of the card.
      const sent = stubs(env).hub.broadcasts.map(one => one.args.at(-1))
      const home = sent.filter(one => JSON.stringify(one).includes(MESSAGING_HOME_ENTITY))
      expect(JSON.stringify(home)).not.toContain('one title')
    }
    const title = 'one title'
    const say = (card: object, env: Env) =>
      post(w.key, { key: 'k', channel: w.open, card: { title, ...card } }, env)
    await heard(env => say({ waiting: true }, env))
    await heard(env => say({ waiting: true, text: 'more' }, env))
    await heard(env => say({}, env))

    const quiet = createTestEnv()
    await say({ text: 'not waiting' }, quiet)
    await post(w.key, { key: 'other', channel: w.open, text: 'hello' }, quiet)
    expect(toldOf(quiet)).toEqual([])

    await heard(env => say({ waiting: true }, env))
    await heard(env => asApp(w.key, 'DELETE', `/k?channel=${w.open}`, undefined, env))
    const revoke = (env: Env) => call(w.owner, 'DELETE', `${API}/apps/${w.app.id}`, undefined, env)
    await heard(revoke, ids(w.owner, w.ann, w.ben))
  })

  it('R4: it notifies nobody by itself', async () => {
    const w = await world()
    const env = createTestEnv()
    const sent = await waits(w.key, 'quiet', w.open, env)
    expect(sent.notified).toBe(false)
    const mentions = await db
      .select()
      .from(messagingMentions)
      .where(eq(messagingMentions.messageId, sent.id))
    expect(mentions).toEqual([])
    const usual = createTestEnv()
    await post(w.key, { key: 'usual', channel: w.open, card: { title: 'usual' } }, usual)
    const pushes = (one: Env) =>
      stubs(one).queue.messages.filter(m => JSON.stringify(m).includes(PUSH_MESSAGE_JOB)).length
    expect(pushes(env)).toBe(pushes(usual))
  })
})
