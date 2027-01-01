/**
 * Apps that post into a workspace (`@rocketflare/shared/apps`): who manages them, and what they post with a key over
 * the real app. A test's name starts with the rule it proves.
 */

import { users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createTestEnv,
  createTestSession,
  createTestUser,
  json,
  linkUserToTenant,
  request,
  runQueuedJobs,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import {
  APP_URGENT_AN_HOUR,
  type App,
  appKeyPattern,
  appKeySchema,
  appListSchema,
  appMeSchema,
  channelAppsSchema,
  type Posted,
  postedSchema,
} from '@rocketflare/shared/apps/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { splitMentions } from '@rocketflare/shared/mentions/index'
import {
  INDEX_THREAD_JOB,
  MESSAGING_CHANGED_ENTITY,
  PUSH_MESSAGE_JOB,
} from '@rocketflare/shared/messaging/index'
import { and, asc, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  messagingApps,
  messagingChannelMembers,
  messagingChannels,
  messagingFactReading,
  messagingMentions,
  messagingMessages,
  messagingNoticeReading,
} from '@/messaging/db/schema'
import { conversation, type Person, told } from './conversation'
import { browser } from './push-devices'

const db = setupTestDatabase()
const t = conversation(db)
const { workspace, channel, send, page, call, url, thread } = t

type Env = ReturnType<typeof createTestEnv>

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const HOOKS = '/api/hooks/messaging/apps'
const API = '/api/messaging'

async function answered<T = unknown>(res: Response | Promise<Response>, status = 200): Promise<T> {
  const answer = await res
  expect([answer.status, answer.status === status ? '' : await answer.clone().text()]).toEqual([
    status,
    '',
  ])
  return (status === 204 ? undefined : await json(answer)) as T
}
async function refused(res: Response | Promise<Response>, status: number, code: string) {
  const answer = await res
  const body = await json<{ statusCode: number; code?: string }>(answer)
  expect([answer.status, body.statusCode, body.code]).toEqual([status, status, code])
}

/** A call by an app, with its key and no session. */
const asApp = (
  key: string,
  method: string,
  path: string,
  body?: unknown,
  env: Env = createTestEnv()
) =>
  request(
    `${HOOKS}${path}`,
    { method, headers: { Authorization: `Bearer ${key}` } },
    { env, json: body }
  )

const postIt = (key: string, body: unknown, env?: Env) =>
  asApp(key, 'POST', '/v1/messages', body, env)

async function posted(key: string, body: unknown, status = 201, env?: Env): Promise<Posted> {
  return postedSchema.parse(await answered(postIt(key, body, env), status))
}

const slack = (key: string, body: string, type = 'application/json', env: Env = createTestEnv()) =>
  request(
    `${HOOKS}/slack?key=${key}`,
    { method: 'POST', headers: { 'Content-Type': type }, body },
    { env }
  )

async function makeApp(
  who: Person,
  channelIds: string[],
  extra: Record<string, unknown> = {},
  env?: Env
) {
  const res = call(who, 'POST', `${API}/apps`, { name: 'Deploys', channelIds, ...extra }, env)
  return appKeySchema.parse(await answered(res, 201))
}

async function world() {
  const w = await workspace()
  return {
    ...w,
    open: await channel(w.tenantId, 'public', [w.ann, w.ben, w.cat], w.ben),
    secret: await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann),
  }
}

async function guestOf(tenantId: string): Promise<Person> {
  const user = await createTestUser(db)
  await linkUserToTenant(db, user.id, tenantId, GUEST_ROLE as 'member')
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, name: user.name, headers }
}

const emailOf = async (who: Person) => {
  const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, who.id))
  return row?.email ?? ''
}

const rowsIn = (channelId: string) =>
  db
    .select()
    .from(messagingMessages)
    .where(eq(messagingMessages.channelId, channelId))
    .orderBy(asc(messagingMessages.rev))

const rowOf = async (id: string) => {
  const [row] = await db.select().from(messagingMessages).where(eq(messagingMessages.id, id))
  if (!row) throw new Error('no such message')
  return row
}

const mentionsOf = (messageId: string) =>
  db.select().from(messagingMentions).where(eq(messagingMentions.messageId, messageId))

const listApps = async (who: Person) =>
  appListSchema.parse(await answered(call(who, 'GET', `${API}/apps`))).items
const appIn = async (who: Person, id: string): Promise<App> => {
  const found = (await listApps(who)).find(app => app.id === id)
  if (!found) throw new Error('no such app')
  return found
}

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const png = Buffer.from(PNG).toString('base64')

describe('R1: posting with a key', () => {
  it('R1: makes an app, shows its key once, and posts a card as the app', async () => {
    const w = await world()
    const env = createTestEnv()
    const made = await makeApp(w.owner, [w.open], { picture: png }, env)
    expect(made.key).toMatch(appKeyPattern)
    expect(made.slackUrl).toBe(`${made.url}${HOOKS}/slack?key=${made.key}`)
    expect(made.app).toMatchObject({ keyHint: made.key.slice(-4), lastPostedAt: null })
    expect(JSON.stringify(await listApps(w.owner))).not.toContain(made.key)

    const picture = await call(w.cat, 'GET', made.app.pictureUrl ?? '', undefined, env)
    expect(picture.status).toBe(200)
    expect(new Uint8Array(await picture.arrayBuffer())).toEqual(PNG)

    const me = appMeSchema.parse(await answered(asApp(made.key, 'GET', '/v1/me')))
    expect(me.app.id).toBe(made.app.id)
    expect(me.channels.map(c => c.id)).toEqual([w.open])

    const sent = await posted(made.key, {
      text: 'Shipped',
      card: { title: 'Deploy 42', status: { label: 'Done', tone: 'good' } },
    })
    expect(sent).toMatchObject({ created: true, notified: false })
    expect(decodeURIComponent(sent.url)).toContain(`/channels/${w.open}?message=1`)
    const [message] = (await page(w.ann, w.open)).items
    expect(message).toMatchObject({
      id: sent.id,
      app: { id: made.app.id },
      author: { id: made.app.id, name: 'Deploys', avatarUrl: made.app.pictureUrl },
      body: 'Shipped\nDeploy 42 · Done',
      card: { above: 'Shipped', title: 'Deploy 42' },
    })
    expect((await appIn(w.owner, made.app.id)).lastPostedAt).not.toBeNull()
  })

  it('R1: sends the channel’s members the post itself, as they would read it, and a guest none of it', async () => {
    const w = await world()
    const guest = await guestOf(w.tenantId)
    await db
      .insert(messagingChannelMembers)
      .values({ tenantId: w.tenantId, channelId: w.open, userId: guest.id })
    const { key } = await makeApp(w.owner, [w.open])
    const inSecret = await makeApp(w.ann, [w.secret])
    const env = createTestEnv()
    const text = `Shipped by <${await emailOf(w.ben)}>`
    await posted(key, { text, card: { title: 'Deploy 42' } }, 201, env)

    const withText = stubs(env)
      .hub.broadcasts.map(({ args }) => args)
      .filter(args => JSON.stringify(args.at(-1)).includes('Deploy 42'))
    expect(withText).toHaveLength(1)
    expect([withText[0]?.[1]].flat().map(String).sort()).toEqual(
      [w.ann.id, w.ben.id, w.cat.id].sort()
    )
    const [message] = (await page(w.cat, w.open)).items
    const event = JSON.parse(JSON.stringify(withText[0]?.at(-1)))
    expect(event.payload.arrived.message).toEqual(JSON.parse(JSON.stringify(message)))

    // Its card changed later, as a deploy's does.
    const later = createTestEnv()
    const deploy = (title: string, status: number, env?: Env) =>
      posted(key, { key: 'deploy', card: { title } }, status, env)
    await deploy('Started', 201)
    await deploy('Finished', 200, later)
    const changed = stubs(later)
      .hub.broadcasts.map(({ args }) => JSON.parse(JSON.stringify(args.at(-1))).payload)
      .find(payload => payload.entity === MESSAGING_CHANGED_ENTITY)
    const now = (await page(w.cat, w.open)).items.at(-1)
    expect(changed).toMatchObject({
      messageId: now?.id,
      rev: now?.rev,
      change: { edit: { body: 'Finished', card: { title: 'Finished' } } },
    })

    const quiet = createTestEnv()
    await posted(inSecret.key, { text: 'secret words' }, 201, quiet)
    const secret = stubs(quiet)
      .hub.broadcasts.map(({ args }) => args)
      .filter(args => JSON.stringify(args).includes('secret words'))
    expect(secret.map(args => [args[1]].flat().map(String).sort())).toEqual([
      [w.ann.id, w.ben.id].sort(),
    ])
  })

  it('R1: refuses a wrong, malformed, revoked or replaced key with one identical answer', async () => {
    const w = await world()
    const { key, app } = await makeApp(w.owner, [w.open])
    const next = async (keepOld: boolean) =>
      appKeySchema.parse(
        await answered(call(w.owner, 'POST', `${API}/apps/${app.id}/key`, { keepOld }))
      ).key
    const second = await next(true)
    await posted(key, { text: 'old still works' })
    await posted(second, { text: 'new works' })
    expect((await appIn(w.owner, app.id)).oldKeyUntil).not.toBeNull()

    await db
      .update(messagingApps)
      .set({ oldKeyUntil: new Date(Date.now() - 1000) })
      .where(eq(messagingApps.id, app.id))
    const expired = await asApp(key, 'GET', '/v1/me')
    const third = await next(false)
    const replaced = await asApp(second, 'GET', '/v1/me')
    await answered(call(w.owner, 'DELETE', `${API}/apps/${app.id}`), 204)
    const revoked = await asApp(third, 'GET', '/v1/me')
    const wrong = await asApp(`echoapp_${'a'.repeat(43)}`, 'GET', '/v1/me')
    const malformed = await asApp('nonsense', 'POST', '/v1/messages', { nothing: true })

    const answers = [expired, replaced, revoked, wrong, malformed]
    const bodies = await Promise.all(
      answers.map(async res => {
        const { requestId: _, ...body } = await json<Record<string, unknown>>(res)
        return JSON.stringify([res.status, body])
      })
    )
    expect(new Set(bodies).size).toBe(1)
    expect(bodies[0]).toContain('app_key_refused')
    expect(bodies[0]).toContain('401')
    for (const bad of [third, 'nonsense', '']) {
      const res = await slack(bad, '{"text":"hi"}')
      expect([res.status, await res.text()]).toEqual([404, 'no_service'])
    }
  })

  it('R1: the same key at the same moment makes one message, and a changed one is quiet', async () => {
    const w = await world()
    const { key } = await makeApp(w.owner, [w.open], { mayNotify: true })
    const env = createTestEnv()
    const both = await Promise.all(
      [1, 2].map(() => postIt(key, { key: 'a/b?c', text: 'one' }, env))
    )
    expect(both.map(res => res.status).sort()).toEqual([200, 201])
    const [first] = await rowsIn(w.open)
    expect(await rowsIn(w.open)).toHaveLength(1)

    const same = await posted(key, { key: 'a/b?c', text: 'one' }, 200)
    expect(same.created).toBe(false)
    expect((await rowOf(same.id)).rev).toBe(first?.rev)

    const quiet = createTestEnv({ WEB_PUSH_PRIVATE_KEY: await pushSecret() })
    const changed = await posted(
      key,
      { key: 'a/b?c', text: `two <@${await emailOf(w.ann)}>`, urgent: true },
      200,
      quiet
    )
    expect(changed).toMatchObject({ id: same.id, created: false, notified: false })
    const now = await rowOf(same.id)
    expect(now.rev).toBeGreaterThan(first?.rev ?? 0)
    expect(now.seq).toBe(first?.seq)
    expect((await mentionsOf(same.id)).map(m => [m.userId, m.readAt !== null])).toEqual([
      [w.ann.id, true],
    ])
    expect(stubs(quiet).queue.messages.map(m => JSON.stringify(m))).not.toContainEqual(
      expect.stringContaining(PUSH_MESSAGE_JOB)
    )

    // Taken back, its name is free again. One that is not there is no error.
    const gone = () => asApp(key, 'DELETE', `/v1/messages/${encodeURIComponent('a/b?c')}`)
    await answered(gone(), 204)
    await answered(gone(), 204)
    expect(await rowOf(same.id)).toMatchObject({ body: '', card: null, appKey: null })
    expect((await posted(key, { key: 'a/b?c', text: 'again' })).id).not.toBe(same.id)
  })

  it('R1: replies under its own message by threadKey, and names a channel when it has several', async () => {
    const w = await world()
    const { key } = await makeApp(w.owner, [w.open])
    const many = await makeApp(w.ann, [w.secret])

    await posted(key, { key: 'root', text: 'build started' })
    const reply = await posted(key, { threadKey: 'root', text: 'build done' })
    const [root] = (await page(w.ann, w.open)).items
    expect(root?.thread).toMatchObject({ replyCount: 1, repliers: [] })
    expect((await thread(w.ann, w.open, root?.id ?? '')).items.map(m => m.id)).toEqual([reply.id])
    expect(decodeURIComponent(reply.url)).toContain(`thread=${root?.id}`)
    await send(w.ann, w.open, 'thanks', root?.id)
    await refused(postIt(key, { threadKey: 'nothing', text: 'x' }), 409, 'thread_missing')
    await refused(postIt(key, { channel: w.secret, text: 'x' }), 403, 'channel_refused')
    await refused(postIt(many.key, { channel: 'nowhere', text: 'x' }), 403, 'channel_refused')

    const two = await makeApp(w.owner, [w.open])
    const room = await channel(w.tenantId, 'public', [w.ann], w.ann)
    await answered(call(w.owner, 'PUT', `${API}/apps/${two.app.id}/channels/${room}`))
    await refused(postIt(two.key, { text: 'x' }), 400, 'channel_needed')
    const name = (await t.view(w.ann, room)).name ?? ''
    await posted(two.key, { channel: name, text: 'by name' })
    await posted(two.key, { channel: room, text: 'by id' })
    expect(await rowsIn(room)).toHaveLength(2)
  })

  it('R1: holds each app to its own number of posts a minute, and apps do not share one', async () => {
    const w = await world()
    const env = createTestEnv()
    const one = await makeApp(w.owner, [w.open], {}, env)
    const two = await makeApp(w.owner, [w.open], {}, env)
    const me = (key: string) => asApp(key, 'GET', '/v1/me', undefined, env)
    // Both from one address, and together past what the sign-in pages allow one.
    for (let i = 0; i < 40; i++) expect((await me(two.key)).status).toBe(200)
    const answers: Response[] = []
    for (let i = 0; i < 62; i++) answers.push(await me(one.key))
    const over = answers.filter(res => res.status === 429)
    expect(answers.filter(res => res.status === 200).length).toBeGreaterThanOrEqual(50)
    expect(over.length).toBeGreaterThan(0)
    expect(Number(over[0]?.headers.get('Retry-After'))).toBeGreaterThan(0)
    const worded = await slack(one.key, '{"text":"hi"}', 'application/json', env)
    expect([worded.status, await worded.text()]).toEqual([429, 'rate_limited'])
    expect(worded.headers.get('Retry-After')).not.toBeNull()
  })
})

describe('R2: the Slack-style address', () => {
  it('R2: takes what Slack’s webhooks take and answers as Slack does', async () => {
    const w = await world()
    const { key, app } = await makeApp(w.owner, [w.open])
    const ok = async (res: Promise<Response>) => {
      const answer = await res
      expect([answer.status, await answer.text()]).toEqual([200, 'ok'])
      expect(answer.headers.get('Content-Type')).toContain('text/plain')
    }
    await ok(slack(key, '{"text":"*bold* <https://example.com|here> <!channel>"}'))
    const form = `payload=${encodeURIComponent('{"text":"by form"}')}`
    await ok(slack(key, form, 'application/x-www-form-urlencoded'))
    for (const [body, words] of [
      ['{}', 'no_text'],
      ['{nonsense', 'invalid_payload'],
    ] as const) {
      const res = await slack(key, body)
      expect([res.status, await res.text()]).toEqual([400, words])
    }
    const rows = await rowsIn(w.open)
    expect(rows.map(row => row.appId)).toEqual([app.id, app.id])
    expect(rows[1]?.body).toBe('by form')
  })

  it('R2: refuses a body over 1 MB, a form as well as JSON', async () => {
    const w = await world()
    const { key } = await makeApp(w.owner, [w.open])
    const big = 'x'.repeat(1_100_000)
    expect((await slack(key, JSON.stringify({ text: big }))).status).toBe(413)
    expect((await slack(key, `payload=${big}`, 'application/x-www-form-urlencoded')).status).toBe(
      413
    )
  })
})

describe('R1: an app’s words are only words', () => {
  it('R1: mentions only a person in the channel, by address, and reaches nobody by a token', async () => {
    const w = await world()
    const { key } = await makeApp(w.owner, [w.open], { mayNotify: true })
    const ann = await emailOf(w.ann)
    const outside = await emailOf(w.admin)
    const nasty = `<<@channel>> <@<@channel>> <@echo> <@${w.ben.id}> <<@echo>>`
    const sent = await posted(key, {
      text: `${nasty} <<@${ann.toUpperCase()}>> <@<@${ann}>> <@${outside}>`,
      card: {
        title: `${nasty} <@${ann}>`,
        text: `${nasty} <<@${ann}>> <@nobody@example.com>`,
        fields: [{ name: '<<@channel>> <@<@echo>>', value: `${nasty} <<@${ann}>>` }],
        actions: [{ label: '<<@channel>>', url: 'https://example.com/<@channel>?q=<@echo>' }],
      },
    })
    const row = await rowOf(sent.id)
    const parts = splitMentions(row.body)
    expect(parts.filter(part => part.kind !== 'text')).toEqual(
      parts.filter(part => part.kind === 'person' && part.userId === w.ann.id)
    )
    expect(parts.some(part => part.kind === 'person')).toBe(true)
    for (const words of [row.card?.title, row.card?.fields[0]?.value, row.card?.fields[0]?.name])
      expect(words).not.toContain('<@')
    expect((await mentionsOf(sent.id)).map(m => [m.userId, m.viaChannel])).toEqual([
      [w.ann.id, false],
    ])
    expect(row.body).toContain(`@${outside}`)
    // It asks Echo nothing: no answer in the making, and only its own message.
    expect((await rowsIn(w.open)).map(r => r.echoState)).toEqual([null])
  })

  it('R4: notifies only if allowed, a few an hour, and muting still wins', async () => {
    const w = await world()
    const env = createTestEnv({ WEB_PUSH_PRIVATE_KEY: await pushSecret() })
    const plain = await makeApp(w.owner, [w.open], {}, env)
    const loud = await makeApp(w.owner, [w.open], { mayNotify: true }, env)
    const devices = new Map<string, Person>()
    for (const who of [w.ann, w.cat]) {
      const device = await browser()
      devices.set(device.endpoint, who)
      const { endpoint, keys } = device
      await answered(
        call(who, 'POST', `${API}/notifications/devices`, { endpoint, keys }, env),
        204
      )
    }
    await answered(call(w.cat, 'PUT', `${API}/channels/${w.open}/notify`, { level: 'muted' }, env))
    const notified: string[] = []
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const who = devices.get(String(input instanceof Request ? input.url : input))
      if (who) notified.push(who.id)
      return new Response(null, { status: 201 })
    })
    const push = () => runQueuedJobs(env, db, PUSH_MESSAGE_JOB)

    const ignored = await posted(plain.key, { text: 'quiet', urgent: true }, 201, env)
    expect(ignored.notified).toBe(false)
    await push()
    expect(notified).toEqual([])

    for (let i = 0; i < APP_URGENT_AN_HOUR; i++)
      expect((await posted(loud.key, { text: `n${i}`, urgent: true }, 201, env)).notified).toBe(
        true
      )
    await push()
    expect(notified).toEqual(Array(APP_URGENT_AN_HOUR).fill(w.ann.id))
    const over = await posted(loud.key, { text: 'one more', urgent: true }, 201, env)
    expect(over.notified).toBe(false)
    expect(await mentionsOf(over.id)).toEqual([])
  })

  it('R1: is left out of facts, noticing and Home, and is found by search', async () => {
    const w = await world()
    const { key } = await makeApp(w.owner, [w.open])
    const env = createTestEnv()
    const sent = await posted(
      key,
      { text: `We decided on zanzibar, <@${await emailOf(w.ann)}>. Right?` },
      201,
      env
    )
    for (const table of [messagingFactReading, messagingNoticeReading])
      expect(await db.select().from(table).where(eq(table.channelId, w.open))).toEqual([])
    const home = await answered(call(w.ann, 'GET', `${API}/home`, undefined, env))
    expect(JSON.stringify(home)).not.toContain('zanzibar')

    // A person's reply leaves one thing unread for facts, not two.
    await send(w.ben, w.open, 'who?', sent.id, env)
    await posted(key, { text: 'more' }, 201, env)
    const unread = await db
      .select()
      .from(messagingFactReading)
      .where(
        and(eq(messagingFactReading.channelId, w.open), eq(messagingFactReading.placeId, sent.id))
      )
    expect(unread.map(one => one.unread)).toEqual([1])

    await runQueuedJobs(env, db, INDEX_THREAD_JOB)
    const found = await answered(call(w.ann, 'GET', '/api/search?q=zanzibar', undefined, env))
    expect(JSON.stringify(found)).toContain(sent.id)
    expect(JSON.stringify(found)).toContain('Deploys')
  })
})

describe('R3: who manages an app', () => {
  it('R3: owners and admins, and whoever manages a private channel, in that channel', async () => {
    const w = await world()
    const guest = await guestOf(w.tenantId)
    const create = (who: Person, channelIds: string[]) =>
      call(who, 'POST', `${API}/apps`, { name: 'Alerts', channelIds })

    await refused(create(w.ben, [w.open]), 403, 'app_channel_not_yours')
    await refused(create(w.ben, [w.secret]), 403, 'app_channel_not_yours')
    await refused(create(w.owner, [w.secret]), 404, 'not_found')
    expect((await create(guest, [w.open])).status).toBe(403)
    expect((await request(`${API}/apps`, {}, { env: createTestEnv() })).status).toBe(401)
    await refused(call(w.ann, 'GET', `${API}/apps`), 403, 'apps_admins_only')

    const mine = await makeApp(w.ann, [w.secret])
    const ofChannel = async (who: Person) =>
      channelAppsSchema.parse(await answered(call(who, 'GET', url(w.secret, 'apps'))))
    expect(await ofChannel(w.ann)).toMatchObject({ canAdd: true, outsidersRead: false })
    expect(await ofChannel(w.ben)).toMatchObject({
      canAdd: false,
      items: [{ id: mine.app.id, canEdit: false, canRevoke: false }],
    })
    await refused(
      call(w.ben, 'PATCH', `${API}/apps/${mine.app.id}`, { name: 'Mine' }),
      403,
      'app_not_yours'
    )
    await refused(call(w.ben, 'DELETE', `${API}/apps/${mine.app.id}`), 403, 'app_not_yours')
    expect((await call(guest, 'GET', url(w.open, 'apps'))).status).toBe(403)
    const renamed = await answered<App>(
      call(w.ann, 'PATCH', `${API}/apps/${mine.app.id}`, { name: 'Mine', mayNotify: true })
    )
    expect(renamed).toMatchObject({ name: 'Mine', mayNotify: true })
    await refused(
      call(w.ann, 'PUT', `${API}/apps/${mine.app.id}/channels/${w.open}`),
      403,
      'app_channel_not_yours'
    )
    // Who runs a private channel cannot take somebody else's app into it, and so out of their hands.
    const theirs = await makeApp(w.owner, [w.open])
    await refused(
      call(w.ann, 'PUT', `${API}/apps/${theirs.app.id}/channels/${w.secret}`),
      403,
      'app_not_yours'
    )
    // A private channel the caller is not in is as one that is not there.
    const wide = await makeApp(w.owner, [w.open])
    const add = (channelId: string) =>
      call(w.admin, 'PUT', `${API}/apps/${wide.app.id}/channels/${channelId}`)
    await refused(add(w.secret), 404, 'not_found')
    await refused(add(crypto.randomUUID()), 404, 'not_found')
    for (const body of [{ name: 'Echo' }, {}])
      expect((await call(w.ann, 'PATCH', `${API}/apps/${mine.app.id}`, body)).status).toBe(400)
  })

  it('R8: an admin outside a private channel sees whom to ask, never the channel, and can revoke', async () => {
    const w = await world()
    const { app, key } = await makeApp(w.ann, [w.secret])
    const name = (await t.view(w.ann, w.secret)).name ?? ''
    const seen = await appIn(w.admin, app.id)
    expect(seen).toMatchObject({
      channels: [],
      elsewhere: [{ contact: { id: w.ann.id } }],
      addedBy: { id: w.ann.id },
      canEdit: false,
      canRevoke: true,
    })
    for (const hidden of [w.secret, name]) expect(JSON.stringify(seen)).not.toContain(hidden)
    await refused(
      call(w.admin, 'POST', `${API}/apps/${app.id}/key`, { keepOld: false }),
      403,
      'app_not_yours'
    )
    await answered(call(w.admin, 'DELETE', `${API}/apps/${app.id}`), 204)
    expect(await listApps(w.admin)).toEqual([])
    expect((await asApp(key, 'GET', '/v1/me')).status).toBe(401)
  })

  it('R3: another workspace sees nothing of it', async () => {
    const a = await world()
    const b = await world()
    const { app, key } = await makeApp(a.owner, [a.open], { picture: png })
    expect(await listApps(b.owner)).toEqual([])
    for (const res of [
      call(b.owner, 'PATCH', `${API}/apps/${app.id}`, { name: 'x' }),
      call(b.owner, 'DELETE', `${API}/apps/${app.id}`),
      call(b.owner, 'PUT', `${API}/apps/${app.id}/channels/${b.open}`),
      call(b.owner, 'GET', `${API}/apps/${app.id}/picture`),
      call(b.owner, 'GET', url(a.open, 'apps')),
    ])
      expect((await res).status).toBe(404)
    await refused(
      call(b.owner, 'POST', `${API}/apps`, { name: 'x', channelIds: [a.open] }),
      404,
      'not_found'
    )
    await refused(postIt(key, { channel: b.open, text: 'x' }), 403, 'channel_refused')
  })

  it('R3: its message can be deleted, reported and reacted to; nobody is blocked by it', async () => {
    const w = await world()
    const { key, app } = await makeApp(w.owner, [w.open])
    const hidden = await makeApp(w.ann, [w.secret])
    const sent = await posted(key, { key: 'k', card: { title: 'Look' } })
    const quiet = await posted(hidden.key, { text: 'inside' })

    await refused(
      call(w.owner, 'PATCH', url(w.open, `messages/${sent.id}`), { body: 'x' }),
      403,
      'forbidden'
    )
    expect((await call(w.ann, 'PUT', `${API}/blocks/${app.id}`)).status).toBe(404)
    await answered(
      call(w.ben, 'POST', `${API}/reports`, {
        kind: 'message',
        channelId: w.open,
        messageId: sent.id,
        reason: 'other',
      }),
      201
    )
    const reports = await answered<{ items: unknown[] }>(call(w.owner, 'GET', `${API}/reports`))
    expect(reports.items).toMatchObject([{ about: null, message: { app: 'Deploys' } }])

    expect((await call(w.ann, 'DELETE', url(w.open, `messages/${sent.id}`))).status).toBe(403)
    // In a private channel, whoever manages its apps.
    expect((await call(w.ben, 'DELETE', url(w.secret, `messages/${quiet.id}`))).status).toBe(403)
    expect((await call(w.owner, 'DELETE', url(w.secret, `messages/${quiet.id}`))).status).toBe(404)
    await answered(call(w.ann, 'DELETE', url(w.secret, `messages/${quiet.id}`)))
    await answered(call(w.admin, 'DELETE', url(w.open, `messages/${sent.id}`)))
    expect(await rowOf(sent.id)).toMatchObject({ body: '', card: null, appKey: null })
    expect((await posted(key, { key: 'k', text: 'new' })).id).not.toBe(sent.id)
  })

  it('R3: a message with a card cannot be edited', async () => {
    const w = await world()
    const mine = await send(w.ann, w.open, 'card to be')
    await db
      .update(messagingMessages)
      .set({ card: { title: 'T', fields: [], actions: [] } })
      .where(eq(messagingMessages.id, mine.id))
    await refused(
      call(w.ann, 'PATCH', url(w.open, `messages/${mine.id}`), { body: 'other' }),
      409,
      'card_fixed'
    )
  })
})

async function pushSecret() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ])) as CryptoKeyPair
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return Buffer.from(JSON.stringify(jwk)).toString('base64url')
}

describe('R12: an app and its channel, made together', () => {
  const create = (who: Person, body: object, env?: Env) =>
    call(who, 'POST', `${API}/apps`, { name: 'Gantry', ...body }, env)
  const own = (kind: 'public' | 'private', more: object = {}) => ({
    newChannel: { kind, name: 'Gantry Stops', ...more },
  })
  const channelsOf = async (tenantId: string) =>
    (await db.select().from(messagingChannels).where(eq(messagingChannels.tenantId, tenantId))).map(
      one => one.name
    )
  const appsOf = (tenantId: string) =>
    db.select().from(messagingApps).where(eq(messagingApps.tenantId, tenantId))

  it.each(['public', 'private'] as const)('makes a %s one, with its people', async kind => {
    const w = await world()
    const env = createTestEnv()
    const res = await create(w.owner, own(kind, { userIds: [w.ann.id] }), env)
    const made = appKeySchema.parse(await answered(res, 201))
    expect(made.app.channels).toMatchObject([{ name: 'gantry-stops', kind, canRemove: true }])
    const channelId = made.app.channels[0]?.id ?? ''
    const members = await db
      .select({ userId: messagingChannelMembers.userId })
      .from(messagingChannelMembers)
      .where(eq(messagingChannelMembers.channelId, channelId))
    expect(members.map(one => one.userId).sort()).toEqual([w.owner.id, w.ann.id].sort())
    await posted(made.key, { text: 'hello' })
    expect((await page(w.ann, channelId)).items).toHaveLength(1)
    expect((await call(w.cat, 'GET', url(channelId))).status).toBe(kind === 'public' ? 200 : 404)
    expect(told(env, 'messaging:channels')).toEqual(
      expect.arrayContaining([w.owner.id, w.ann.id].sort())
    )
    expect(told(env, 'messaging:channels').includes('everyone')).toBe(kind === 'public')
  })

  it('takes one beside channels that are there', async () => {
    const w = await world()
    const res = await create(w.owner, { channelIds: [w.open], ...own('private') })
    const { app } = appKeySchema.parse(await answered(res, 201))
    expect(app.channels.map(one => one.name)).toContain('gantry-stops')
    expect(app.channels).toHaveLength(2)
  })

  it('is refused by the rules of both: a member has a private one alone, a guest none', async () => {
    const w = await world()
    await refused(create(w.ann, own('public')), 403, 'app_channel_not_yours')
    await answered(create(w.ann, own('private')), 201)
    expect((await create(await guestOf(w.tenantId), own('private'))).status).toBe(403)
    const other = await world()
    const strangers = own('private', { userIds: [other.ann.id] })
    await refused(create(w.owner, strangers), 400, 'unknown_person')
    await refused(
      create(w.owner, { channelIds: [other.open], ...own('private') }),
      404,
      'not_found'
    )
    expect((await create(w.owner, {})).status).toBe(400)
    expect(await appsOf(w.tenantId)).toHaveLength(1)
    expect((await channelsOf(w.tenantId)).filter(name => name === 'gantry-stops')).toHaveLength(1)
  })

  it('leaves neither when the channel cannot be made, nor when the app cannot', async () => {
    const w = await world()
    await answered(
      call(w.owner, 'POST', `${API}/channels`, { kind: 'public', name: 'gantry-stops' }),
      201
    )
    const env = createTestEnv()
    await refused(
      create(w.owner, { picture: png, ...own('public') }, env),
      409,
      'channel_name_taken'
    )
    expect(await appsOf(w.tenantId)).toEqual([])

    // The channel is made first: the app failing takes it away again.
    const before = await channelsOf(w.tenantId)
    await makeApp(w.owner, [w.open])
    const [there] = await appsOf(w.tenantId)
    vi.spyOn(crypto, 'randomUUID').mockReturnValue(there?.id as ReturnType<Crypto['randomUUID']>)
    const clash = await create(w.owner, { newChannel: { kind: 'private', name: 'mine' } })
    vi.restoreAllMocks()
    expect(clash.status).toBeGreaterThanOrEqual(400)
    expect(await channelsOf(w.tenantId)).toEqual(before)
    expect(await appsOf(w.tenantId)).toHaveLength(1)
  })
})
