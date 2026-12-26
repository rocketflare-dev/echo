/**
 * Browser notifications: the caller's own settings and browsers, who one message notifies and on
 * which of them, what it says, and what goes to the push service. Outbound `fetch` is a stub that
 * keeps what was posted; each body is decrypted as the browser would, and the job runs through the
 * real consumer.
 */

import { rows } from '@rocketflare/kit-sdk/db'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { testHost } from '@rocketflare/kit-testkit/fixtures/entry-points'
import {
  createTestEnv,
  directUpload,
  json,
  request,
  runQueuedJobs,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { channelSchema } from '@rocketflare/shared/channels/index'
import { sentMessageSchema } from '@rocketflare/shared/messages/index'
import { PUSH_MESSAGE_JOB, PUSH_TEST_JOB } from '@rocketflare/shared/messaging/index'
import {
  type NotifyLevel,
  notificationSettingsSchema,
  openMessagePath,
  type PushPayload,
  pushPayloadSchema,
  recentNotificationsSchema,
  testTag,
} from '@rocketflare/shared/notifications/index'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  messagingChannelMembers,
  messagingChannels,
  messagingMessages,
  messagingPushDevices,
} from '@/messaging/db/schema'
import { pushPayload } from '@/messaging/server/notifications/content'
import { pushKey } from '@/messaging/server/notifications/key'
import { isQuietAt } from '@/messaging/server/notifications/quiet'
import {
  encryptPush,
  fromBase64Url,
  toBase64Url,
  vapidAuthorization,
} from '@/messaging/server/notifications/web-push'
import { conversation, type Person } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const { person, workspace, channel, join, leave, url, call, send } = conversation(db)

const BASE = '/api/messaging'
const HOUR = 60 * 60 * 1000
const utf8 = new TextEncoder()
const ECDH = { name: 'ECDH', namedCurve: 'P-256' }

// ---- The server's key, and browsers ------------------------------------------------------------

let env: ReturnType<typeof createTestEnv>
let secret = ''

async function newSecret() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ])) as CryptoKeyPair
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return Buffer.from(JSON.stringify(jwk)).toString('base64url')
}

interface Browser {
  endpoint: string
  keys: { p256dh: string; auth: string }
  pair: CryptoKeyPair
}

async function browser(endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`) {
  const pair = (await crypto.subtle.generateKey(ECDH, false, ['deriveBits'])) as CryptoKeyPair
  const point = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer
  const auth = crypto.getRandomValues(new Uint8Array(16))
  const keys = { p256dh: toBase64Url(point), auth: toBase64Url(auth) }
  return { endpoint, keys, pair } satisfies Browser
}

type Bytes = Uint8Array<ArrayBuffer>
const hkdf = async (salt: Bytes, ikm: Bytes, info: Bytes, length: number) => {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const params = { name: 'HKDF', hash: 'SHA-256', salt, info }
  return new Uint8Array(await crypto.subtle.deriveBits(params, key, length * 8))
}

/** RFC 8291 from the browser's side. */
async function decrypt(body: Uint8Array, { keys, pair }: Browser) {
  const salt = body.slice(0, 16)
  const idLength = body[20] ?? 0
  const server = body.slice(21, 21 + idLength)
  const serverKey = await crypto.subtle.importKey('raw', server, ECDH, false, [])
  const agree = { name: 'ECDH', public: serverKey } as never
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agree, pair.privateKey, 256))
  const info = Buffer.concat([utf8.encode('WebPush: info\0'), fromBase64Url(keys.p256dh), server])
  const ikm = await hkdf(fromBase64Url(keys.auth), shared, new Uint8Array(info), 32)
  const cek = await hkdf(salt, ikm, utf8.encode('Content-Encoding: aes128gcm\0'), 16)
  const iv = await hkdf(salt, ikm, utf8.encode('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const record = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body.slice(21 + idLength))
  )
  expect(record.at(-1)).toBe(2)
  return new TextDecoder().decode(record.slice(0, -1))
}

// ---- The push service --------------------------------------------------------------------------

interface Posted {
  endpoint: string
  init: RequestInit
  body: Uint8Array
}
let posted: Posted[] = []
/** What the push service answers for an endpoint; `'down'` cannot be reached. */
let answers = new Map<string, number | 'down'>()
let open = 0
let most = 0

beforeAll(async () => {
  secret = await newSecret()
})

beforeEach(() => {
  env = createTestEnv({ WEB_PUSH_PRIVATE_KEY: secret })
  posted = []
  answers = new Map()
  open = 0
  most = 0
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    open += 1
    most = Math.max(most, open)
    await new Promise(resolve => setTimeout(resolve, 1))
    open -= 1
    posted.push({ endpoint: String(input), init, body: init.body as Uint8Array })
    const answer = answers.get(String(input)) ?? 201
    if (answer === 'down') throw new TypeError('fetch failed')
    return new Response(null, { status: answer })
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const runPush = async () => (await runQueuedJobs(env, db, PUSH_MESSAGE_JOB)).map(job => job.outcome)

type Queued = { type: string; attempt?: number; payload: { deviceIds?: string[] } }
const delayOf = (message?: { options?: unknown }) =>
  (message?.options as { delaySeconds?: number } | undefined)?.delaySeconds
const queued = () =>
  stubs(env).queue.messages.filter(m => (m.body as Queued).type === PUSH_MESSAGE_JOB)

// ---- People, calls -----------------------------------------------------------------------------

const api = (who: Person, method: string, path: string, body?: unknown) =>
  call(who, method, `${BASE}${path}`, body, env)

async function register(who: Person, on?: Browser) {
  const device = on ?? (await browser())
  const { endpoint, keys } = device
  const res = await api(who, 'POST', '/notifications/devices', { endpoint, keys })
  expect(res.status).toBe(204)
  return device
}

const setLevel = (who: Person, channelId: string, level: NotifyLevel) =>
  api(who, 'PUT', `/channels/${channelId}/notify`, { level })

const settings = async (who: Person) => {
  const res = await api(who, 'GET', '/notifications/settings')
  expect(res.status).toBe(200)
  return notificationSettingsSchema.parse(await json(res))
}

const say = (who: Person, channelId: string, body: string, rootId?: string) =>
  send(who, channelId, body, rootId, env)

const at = (who: Person) => `<@${who.id}>`

const devicesOf = (tenantId: string) =>
  db.select().from(messagingPushDevices).where(eq(messagingPushDevices.tenantId, tenantId))

/** Each browser's notifications, decrypted; the posts are then forgotten. */
async function received(...browsers: Browser[]): Promise<PushPayload[][]> {
  const got = await Promise.all(
    browsers.map(async one => {
      const mine = posted.filter(post => post.endpoint === one.endpoint)
      return Promise.all(
        mine.map(async post => pushPayloadSchema.parse(JSON.parse(await decrypt(post.body, one))))
      )
    })
  )
  posted = []
  return got
}

/** Run the job for what was just said: how many notifications each browser got. */
async function deliver(...browsers: Browser[]) {
  expect((await runPush()).every(outcome => outcome === 'ack')).toBe(true)
  return (await received(...browsers)).map(list => list.length)
}

/** A workspace with a channel of ann, ben and cat, and a browser each for ben and cat. */
async function room(kind: 'public' | 'private' | 'dm' = 'public') {
  const w = await workspace()
  const id = await channel(w.tenantId, kind, [w.ann, w.ben, w.cat], w.ann)
  const [ben, cat] = [await register(w.ben), await register(w.cat)]
  return { ...w, id, devices: { ben, cat } }
}

// ---- Tests -------------------------------------------------------------------------------------

describe('own settings and browsers', () => {
  it('R3: quiet hours are read back, and cleared', async () => {
    const w = await workspace()
    const publicKey = pushKey(testHost.config(env))?.publicKey ?? ''
    expect(publicKey).toHaveLength(87)
    expect(await settings(w.ann)).toEqual({ quietHours: null, publicKey })
    const quietHours = { start: '22:00', end: '07:00', timeZone: 'Europe/London' }
    const put = await api(w.ann, 'PUT', '/notifications/settings', { quietHours })
    expect(put.status).toBe(200)
    expect((await settings(w.ann)).quietHours).toEqual(quietHours)
    expect((await settings(w.ben)).quietHours).toBeNull()
    await api(w.ann, 'PUT', '/notifications/settings', { quietHours: null })
    expect((await settings(w.ann)).quietHours).toBeNull()

    const bad = await api(w.ann, 'PUT', '/notifications/settings', {
      quietHours: { start: '09:00', end: '09:00', timeZone: 'Europe/London' },
    })
    expect(bad.status).toBe(400)
    expect(await json<{ statusCode: number }>(bad)).toMatchObject({ statusCode: 400 })
  })

  it('R1: a browser already there moves to the caller, and only its owner removes it', async () => {
    const w = await workspace()
    const first = await register(w.ann)
    const before = (await devicesOf(w.tenantId))[0]
    await db
      .update(messagingPushDevices)
      .set({ lastSeenAt: new Date(0) })
      .where(eq(messagingPushDevices.tenantId, w.tenantId))
    const again = { ...(await browser(first.endpoint)) }
    await register(w.ben, again)
    const [row, ...others] = await devicesOf(w.tenantId)
    expect(others).toEqual([])
    expect(row).toMatchObject({ id: before?.id, userId: w.ben.id, p256dh: again.keys.p256dh })
    expect(row?.lastSeenAt.getTime()).toBeGreaterThan(Date.now() - HOUR)

    const remove = (who: Person) =>
      api(who, 'POST', '/notifications/devices/remove', { endpoint: first.endpoint })
    expect((await remove(w.ann)).status).toBe(204)
    expect(await devicesOf(w.tenantId)).toHaveLength(1)
    expect((await remove(w.ben)).status).toBe(204)
    expect(await devicesOf(w.tenantId)).toEqual([])
    expect((await remove(w.ben)).status).toBe(204)

    const elsewhere = await api(w.ann, 'POST', '/notifications/devices', {
      endpoint: 'https://example.test/push',
      keys: first.keys,
    })
    expect(elsewhere.status).toBe(400)
  })

  it('R2: a channel’s level is the caller’s own, answered with the channel', async () => {
    const w = await workspace()
    const id = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const res = await setLevel(w.ann, id, 'muted')
    expect(res.status).toBe(200)
    expect(channelSchema.parse(await json(res)).notify).toBe('muted')
    const levels = await db
      .select()
      .from(messagingChannelMembers)
      .where(eq(messagingChannelMembers.channelId, id))
    expect(levels.find(row => row.userId === w.ben.id)?.notify).toBe('mentions')

    const outsider = await setLevel(w.cat, id, 'all')
    expect(outsider.status).toBe(403)
    expect(await json<{ code: string }>(outsider)).toMatchObject({ code: 'not_in_channel' })
  })

  it('R4: nobody outside a private channel, owners and platform admins included, sets or learns anything', async () => {
    const w = await workspace()
    const id = await channel(w.tenantId, 'private', [w.ann])
    const platform = await person(w.tenantId, 'owner', true)
    for (const who of [w.owner, w.admin, w.ben, platform]) {
      expect((await setLevel(who, id, 'all')).status).toBe(404)
    }
  })

  it('R4: another organisation cannot read, move or remove a browser or a setting here', async () => {
    const here = await room()
    const there = await workspace()
    const mine = here.devices.ben
    const quietHours = { start: '01:00', end: '02:00', timeZone: 'UTC' }
    await api(here.ben, 'PUT', '/notifications/settings', { quietHours })
    const snapshot = await devicesOf(here.tenantId)

    expect((await settings(there.ben)).quietHours).toBeNull()
    await register(there.ben, mine)
    await api(there.ben, 'POST', '/notifications/devices/remove', { endpoint: mine.endpoint })
    await api(there.ben, 'PUT', '/notifications/settings', { quietHours: null })
    expect((await setLevel(there.owner, here.id, 'muted')).status).toBe(404)
    expect(await devicesOf(here.tenantId)).toEqual(snapshot)
    expect((await settings(here.ben)).quietHours).toEqual(quietHours)
  })

  it('R4: needs a session, and membership of the workspace', async () => {
    const w = await workspace()
    const anonymous = await request(`${BASE}/notifications/settings`, {}, { env })
    expect(anonymous.status).toBe(401)
    const visitor = await person(w.tenantId, null, true)
    const device = await browser()
    for (const res of [
      await api(visitor, 'GET', '/notifications/settings'),
      await api(visitor, 'PUT', '/notifications/settings', { quietHours: null }),
      await api(visitor, 'POST', '/notifications/devices', device),
      await api(visitor, 'POST', '/notifications/devices/remove', device),
    ]) {
      expect(res.status).toBeGreaterThanOrEqual(400)
    }
    expect(await devicesOf(w.tenantId)).toEqual([])
  })
})

describe('who a message notifies', () => {
  it('R1: every message of a direct message, replies included, on each browser but the author’s', async () => {
    const r = await room('dm')
    const second = await register(r.ben)
    const own = await register(r.ann)
    const { ben, cat } = r.devices
    const root = await say(r.ann, r.id, 'lunch?')
    expect(queued().map(m => delayOf(m))).toEqual([4])
    expect(await deliver(ben, second, cat, own)).toEqual([1, 1, 1, 0])
    await say(r.ann, r.id, 'or tea', root.id)
    expect(await deliver(ben, second, cat, own)).toEqual([1, 1, 1, 0])
  })

  it('R7: ordinary channel messages stay quiet until the person asks for all of them', async () => {
    const r = await room()
    const { ben, cat } = r.devices
    await say(r.ann, r.id, 'morning')
    expect(await deliver(ben, cat)).toEqual([0, 0])
    await setLevel(r.ben, r.id, 'all')
    const root = await say(r.ann, r.id, 'morning again')
    expect(await deliver(ben, cat)).toEqual([1, 0])
    await say(r.cat, r.id, 'a reply', root.id)
    expect(await deliver(ben, cat)).toEqual([0, 0])
  })

  it('R1: a mention by name or by @channel notifies, in the channel and in a thread', async () => {
    const r = await room()
    const { ben, cat } = r.devices
    const root = await say(r.ann, r.id, `${at(r.ben)} look`)
    expect(await deliver(ben, cat)).toEqual([1, 0])
    await say(r.ann, r.id, `${at(r.cat)} too`, root.id)
    expect(await deliver(ben, cat)).toEqual([0, 1])
    await say(r.ann, r.id, '<@channel> all')
    expect(await deliver(ben, cat)).toEqual([1, 1])
    await say(r.ann, r.id, '<@channel> in here', root.id)
    expect(await deliver(ben, cat)).toEqual([1, 1])
  })

  it('R2: a muted channel or direct message notifies nothing, a mention included', async () => {
    for (const kind of ['public', 'dm'] as const) {
      const r = await room(kind)
      const { ben, cat } = r.devices
      await setLevel(r.ben, r.id, 'muted')
      await say(r.ann, r.id, `${at(r.ben)} ${at(r.cat)}`)
      expect(await deliver(ben, cat)).toEqual([0, 1])
    }
  })

  it('R4: someone removed from the channel gets no more, though already queued', async () => {
    const r = await room('private')
    const { ben, cat } = r.devices
    await say(r.ann, r.id, `${at(r.ben)} ${at(r.cat)}`)
    await leave(r.id, r.ben)
    expect(await deliver(ben, cat)).toEqual([0, 1])
    await say(r.ann, r.id, `${at(r.ben)} again`)
    expect(await deliver(ben, cat)).toEqual([0, 0])
  })

  it('R4: a private channel tells nothing to anyone outside it, whatever their role', async () => {
    const w = await workspace()
    const id = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    const platform = await person(w.tenantId, 'owner', true)
    const visiting = await person(w.tenantId, 'member', true)
    const outsiders = [w.owner, w.admin, w.cat, platform, visiting]
    const theirs = []
    for (const who of outsiders) theirs.push(await register(who))
    const inside = await register(w.ben)
    // A platform admin's visit, even with a member row behind it.
    await join(w.tenantId, id, visiting)
    await db
      .update(tenantUsers)
      .set({ role: 'support' })
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, visiting.id)))

    const root = await say(w.ann, id, `${outsiders.map(at).join(' ')} secret`)
    expect(await deliver(inside, ...theirs)).toEqual([0, 0, 0, 0, 0, 0])
    await say(w.ann, id, `<@channel> ${at(w.owner)}`, root.id)
    expect(await deliver(inside, ...theirs)).toEqual([1, 0, 0, 0, 0, 0])
  })

  it('R4: a job naming another organisation’s browsers reaches none of them', async () => {
    const here = await room()
    const there = await room()
    const ids = (await devicesOf(there.tenantId)).map(row => row.id)
    await say(here.ann, here.id, '<@channel>')
    const job = queued()[0]?.body as Queued
    job.payload.deviceIds = ids
    expect(await deliver(there.devices.ben, here.devices.ben)).toEqual([0, 0])
  })

  it('R4: blocked, closed out of messaging, or signed out for a session’s life gets nothing', async () => {
    const r = await room()
    const { ben, cat } = r.devices
    const toBoth = () => say(r.ann, r.id, '<@channel>')

    await db.update(users).set({ blockedAt: new Date() }).where(eq(users.id, r.ben.id))
    await toBoth()
    expect(await deliver(ben, cat)).toEqual([0, 1])
    await db.update(users).set({ blockedAt: null }).where(eq(users.id, r.ben.id))

    await db
      .update(messagingPushDevices)
      .set({ lastSeenAt: new Date(Date.now() - 31 * 24 * HOUR) })
      .where(eq(messagingPushDevices.userId, r.cat.id))
    await toBoth()
    expect(await deliver(ben, cat)).toEqual([1, 0])

    await db
      .update(messagingPushDevices)
      .set({ lastSeenAt: new Date() })
      .where(eq(messagingPushDevices.userId, r.cat.id))
    const admin = await register(r.admin)
    await join(r.tenantId, r.id, r.owner, r.admin)
    // The owner sends: a restriction to groups leaves admins in.
    const groups = async (change: string) => {
      await say(r.owner, r.id, '<@channel>')
      await db.execute(sql.raw(change))
      return deliver(ben, admin)
    }
    const mine = `'${r.tenantId}'`
    expect(
      await groups(
        `insert into domain_settings (tenant_id, domain, access) values (${mine}, 'messaging', 'groups')`
      )
    ).toEqual([0, 1])
    const [type] = rows<{ id: string }>(
      await db.execute(
        sql.raw(`insert into group_types (tenant_id, name) values (${mine}, 'teams') returning id`)
      )
    )
    const [group] = rows<{ id: string }>(
      await db.execute(
        sql.raw(`insert into groups (tenant_id, group_type_id, name)
          values (${mine}, '${type?.id}', 'chat') returning id`)
      )
    )
    await db.execute(
      sql.raw(`insert into domain_grants (tenant_id, group_id, domain, role)
        values (${mine}, '${group?.id}', 'messaging', 'member')`)
    )
    expect(
      await groups(
        `insert into group_members (tenant_id, group_id, user_id) values (${mine}, '${group?.id}', '${r.ben.id}')`
      )
    ).toEqual([1, 1])
    expect(
      await groups(`update domain_settings set enabled = false where tenant_id = ${mine}`)
    ).toEqual([0, 0])
  })

  it('R8: what is read on any device before the job runs notifies nobody', async () => {
    const r = await room()
    const { ben, cat } = r.devices
    await setLevel(r.ben, r.id, 'all')
    await setLevel(r.cat, r.id, 'all')

    const said = await say(r.ann, r.id, 'seen')
    await api(r.ben, 'POST', `/channels/${r.id}/read`, { seq: said.seq })
    const [member] = await db
      .select()
      .from(messagingChannelMembers)
      .where(
        and(
          eq(messagingChannelMembers.channelId, r.id),
          eq(messagingChannelMembers.userId, r.ben.id)
        )
      )
    expect(member?.lastReadSeq).toBe(said.seq)
    expect(await deliver(ben, cat)).toEqual([0, 1])

    const reply = await say(r.ann, r.id, `${at(r.ben)} ${at(r.cat)}`, said.id)
    await db.execute(sql`
      update messaging_thread_members set last_read_seq = ${reply.seq}
      where root_id = ${said.id} and user_id = ${r.ben.id}`)
    expect(await deliver(ben, cat)).toEqual([0, 1])

    const named = await say(r.ann, r.id, `${at(r.ben)} ${at(r.cat)}`, said.id)
    await db.execute(sql`
      update messaging_mentions set read_at = now()
      where message_id = ${named.id} and user_id = ${r.cat.id}`)
    expect(await deliver(ben, cat)).toEqual([1, 0])
  })

  it('R9: nothing arrives in quiet hours, and nothing sent in them arrives later', async () => {
    const r = await room('dm')
    const { ben, cat } = r.devices
    const clock = (offset: number) =>
      new Date(Date.now() + offset).toLocaleTimeString('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
      })
    const quiet = (from: number, to: number) =>
      api(r.ben, 'PUT', '/notifications/settings', {
        quietHours: { start: clock(from), end: clock(to), timeZone: 'Asia/Kolkata' },
      })

    await quiet(-HOUR, HOUR)
    await say(r.ann, r.id, 'now')
    expect(await deliver(ben, cat)).toEqual([0, 1])
    expect(queued()).toEqual([])

    // Sent in quiet hours that have since ended.
    await quiet(-3 * HOUR, -2 * HOUR)
    const earlier = await say(r.ann, r.id, 'earlier')
    await db
      .update(messagingMessages)
      .set({ createdAt: new Date(Date.now() - 2.5 * HOUR) })
      .where(eq(messagingMessages.id, earlier.id))
    expect(await deliver(ben, cat)).toEqual([0, 1])

    await say(r.ann, r.id, 'outside them')
    expect(await deliver(ben, cat)).toEqual([1, 1])
  })

  it('R9: the start is inside, the end is not, past midnight and by the person’s clock', () => {
    const night = { start: '22:00', end: '07:00', timeZone: 'UTC' }
    const quiet = (time: string, hours = night) => isQuietAt(hours, new Date(`2026-06-15T${time}Z`))
    expect(['21:59', '22:00', '00:00', '06:59', '07:00'].map(t => quiet(t))).toEqual([
      false,
      true,
      true,
      true,
      false,
    ])
    const day = { start: '09:00', end: '17:00', timeZone: 'UTC' }
    expect(['08:59', '09:00', '16:59', '17:00'].map(t => quiet(t, day))).toEqual([
      false,
      true,
      true,
      false,
    ])
    // 08:30 UTC is 09:30 in London in June.
    expect(quiet('08:30', { ...day, timeZone: 'Europe/London' })).toBe(true)
  })

  it('R1: an edit, a deleted message and a retried send notify nobody', async () => {
    const r = await room()
    const { ben, cat } = r.devices
    const said = await say(r.ann, r.id, 'plain')
    await runPush()
    await call(r.ann, 'PATCH', url(r.id, `messages/${said.id}`), { body: at(r.ben) }, env)
    expect(queued()).toEqual([])

    // Named by an edit before the first job ran.
    const early = await say(r.ann, r.id, at(r.cat))
    await call(
      r.ann,
      'PATCH',
      url(r.id, `messages/${early.id}`),
      { body: `${at(r.cat)} ${at(r.ben)}` },
      env
    )
    expect(await deliver(ben, cat)).toEqual([0, 1])

    const gone = await say(r.ann, r.id, at(r.ben))
    await call(r.ann, 'DELETE', url(r.id, `messages/${gone.id}`), undefined, env)
    expect(await deliver(ben, cat)).toEqual([0, 0])

    const body = { clientId: crypto.randomUUID(), body: at(r.ben) }
    for (let i = 0; i < 2; i += 1) await call(r.ann, 'POST', url(r.id), body, env)
    expect(queued()).toHaveLength(1)
  })
})

describe('an answer in Ask Echo', () => {
  it('notifies its person as a direct message does, named Echo, unless they have read it', async () => {
    const w = await workspace()
    const phone = await register(w.ann)
    const opened = await api(w.ann, 'POST', '/direct-messages/echo')
    const mine = channelSchema.parse(await json(opened)).id
    const { startJobs, finishRuns } = echoRuns(db)

    await say(w.ann, mine, 'when does it fly?')
    await startJobs(env)
    await finishRuns(env, w.tenantId, [submit({ text: 'On Friday.' })])
    await runPush()
    const [got] = await received(phone)
    expect(got).toMatchObject([{ title: 'Echo', body: 'On Friday.' }])

    const question = await say(w.ann, mine, 'and then?')
    await startJobs(env)
    await finishRuns(env, w.tenantId, [submit({ text: 'Saturday.' })])
    await api(w.ann, 'POST', `/channels/${mine}/messages/${question.id}/thread/read`, { seq: 1 })
    expect(await deliver(phone)).toEqual([0])
  })
})

describe('the desktop app, which asks for what a push would say', () => {
  const recent = async (who: Person, ...channelIds: string[]) => {
    const res = await api(who, 'GET', `/notifications/recent?channels=${channelIds.join(',')}`)
    expect(res.status).toBe(200)
    return recentNotificationsSchema.parse(await json(res)).items
  }
  const tags = async (who: Person, id: string) => (await recent(who, id)).map(item => item.tag)

  it('R1: is told exactly what a browser is: named, answered in a direct message, or asking for all', async () => {
    for (const kind of ['public', 'private', 'dm'] as const) {
      const r = await room(kind)
      const root = await say(r.ann, r.id, `${at(r.ben)} look`)
      await say(r.ann, r.id, 'plain')
      await say(r.ann, r.id, `${at(r.ben)} in here`, root.id)
      await say(r.ann, r.id, 'a plain reply', root.id)
      await setLevel(r.cat, r.id, 'all')
      await runPush()
      const [ben = [], cat = []] = await received(r.devices.ben, r.devices.cat)
      const byTag = (list: PushPayload[]) => list.sort((a, b) => a.tag.localeCompare(b.tag))
      expect(ben).toHaveLength(kind === 'dm' ? 4 : 2)
      expect(cat).toHaveLength(kind === 'dm' ? 4 : 2)
      expect(byTag(await recent(r.ben, r.id))).toEqual(byTag(ben))
      expect(byTag(await recent(r.cat, r.id))).toEqual(byTag(cat))
      expect(await recent(r.ann, r.id)).toEqual([])
    }
  })

  it('R2, R8: nothing muted, deleted, read, named by an edit, or older than a minute', async () => {
    const r = await room('dm')
    const said = await say(r.ann, r.id, 'one')
    expect(await tags(r.ben, r.id)).toEqual([said.id])
    await setLevel(r.ben, r.id, 'muted')
    expect(await tags(r.ben, r.id)).toEqual([])
    await setLevel(r.ben, r.id, 'mentions')
    await api(r.ben, 'POST', `/channels/${r.id}/read`, { seq: said.seq })
    expect(await tags(r.ben, r.id)).toEqual([])
    expect(await tags(r.cat, r.id)).toEqual([said.id])
    await db
      .update(messagingMessages)
      .set({ createdAt: new Date(Date.now() - 61_000) })
      .where(eq(messagingMessages.id, said.id))
    expect(await tags(r.cat, r.id)).toEqual([])
    const gone = await say(r.ann, r.id, 'two')
    await call(r.ann, 'DELETE', url(r.id, `messages/${gone.id}`), undefined, env)
    expect(await tags(r.cat, r.id)).toEqual([])

    const open = await room()
    const plain = await say(open.ann, open.id, 'plain')
    const edit = { body: at(open.ben) }
    await call(open.ann, 'PATCH', url(open.id, `messages/${plain.id}`), edit, env)
    expect(await tags(open.ben, open.id)).toEqual([])
  })

  it('R9: nothing in quiet hours', async () => {
    const r = await room('dm')
    await say(r.ann, r.id, 'late')
    const clock = (offset: number) => new Date(Date.now() + offset).toISOString().slice(11, 16)
    const quietHours = { start: clock(-HOUR), end: clock(HOUR), timeZone: 'UTC' }
    await api(r.ben, 'PUT', '/notifications/settings', { quietHours })
    expect(await tags(r.ben, r.id)).toEqual([])
    expect(await tags(r.cat, r.id)).toHaveLength(1)
  })

  it('R4: nobody outside a conversation, whatever their role, nor another organisation', async () => {
    const here = await workspace()
    const id = await channel(here.tenantId, 'private', [here.ann, here.ben], here.ann)
    const platform = await person(here.tenantId, 'owner', true)
    const there = await workspace()
    await say(here.ann, id, `<@channel> ${at(here.owner)} ${at(here.cat)} secret`)
    expect(await tags(here.ben, id)).toHaveLength(1)
    for (const who of [here.owner, here.admin, here.cat, platform, there.ben, there.owner])
      expect(await recent(who, id)).toEqual([])
    await leave(id, here.ben)
    expect(await recent(here.ben, id)).toEqual([])
    const visitor = await person(here.tenantId, null, true)
    const visit = await api(visitor, 'GET', `/notifications/recent?channels=${id}`)
    expect(visit.status).toBeGreaterThanOrEqual(400)
    const path = `${BASE}/notifications/recent?channels=${id}`
    expect((await request(path, {}, { env })).status).toBe(401)
    expect((await api(here.ann, 'GET', '/notifications/recent?channels=x')).status).toBe(400)
  })

  it('an answer from Echo, once it has been given', async () => {
    const w = await workspace()
    const opened = await api(w.ann, 'POST', '/direct-messages/echo')
    const mine = channelSchema.parse(await json(opened)).id
    const { startJobs, finishRuns } = echoRuns(db)
    await say(w.ann, mine, 'when does it fly?')
    await startJobs(env)
    expect(await recent(w.ann, mine)).toEqual([])
    await finishRuns(env, w.tenantId, [submit({ text: 'On Friday.' })])
    expect(await recent(w.ann, mine)).toMatchObject([{ title: 'Echo', body: 'On Friday.' }])
  })
})

describe('what it says', () => {
  it('R6: who, where, the start of the text with names, and the way to the message', async () => {
    const r = await room()
    await db.update(users).set({ name: 'Sam' }).where(eq(users.id, r.ann.id))
    await db.update(users).set({ name: 'Ben' }).where(eq(users.id, r.ben.id))
    const [{ name } = { name: null }] = await db
      .select({ name: messagingChannels.name })
      .from(messagingChannels)
      .where(eq(messagingChannels.id, r.id))

    const root = await say(r.ann, r.id, `${at(r.ben)}\nsee <@channel>`)
    await runPush()
    const [[first]] = await received(r.devices.ben)
    expect(first).toEqual({
      title: `Sam in #${name}`,
      body: '@Ben see @channel',
      tag: root.id,
      url: openMessagePath(r.tenantId, `/channels/${r.id}?message=${root.seq}`),
    })

    const reply = await say(r.ann, r.id, at(r.ben), root.id)
    await runPush()
    const [[second]] = await received(r.devices.ben)
    expect(second?.url).toBe(
      openMessagePath(r.tenantId, `/channels/${r.id}?thread=${root.id}&message=${reply.seq}`)
    )
  })

  it('R6: files alone are named, and a direct message is titled by its sender', async () => {
    const r = await room('dm')
    await db.update(users).set({ name: 'Sam' }).where(eq(users.id, r.ann.id))
    const file = { bytes: 'words', name: 'plan.txt', type: 'text/plain' }
    const upload = await directUpload(env, r.ann.headers, 'messaging.file', file, {
      channelId: r.id,
      name: file.name,
    })
    const { id } = await json<{ id: string }>(upload)
    const res = await call(
      r.ann,
      'POST',
      url(r.id),
      { clientId: crypto.randomUUID(), body: '', fileIds: [id] },
      env
    )
    sentMessageSchema.parse(await json(res))
    await runPush()
    const [[got]] = await received(r.devices.ben)
    expect(got).toMatchObject({ title: 'Sam', body: 'Sent a file: plan.txt' })
  })

  it('R6: long text is cut whole, and a missing name is “Someone”', () => {
    const said = {
      tenantId: crypto.randomUUID(),
      channelId: crypto.randomUUID(),
      channelName: null,
      messageId: crypto.randomUUID(),
      rootId: null,
      seq: 1,
      authorName: null,
      text: `${'a'.repeat(138)}🎉🎉🎉`,
      fileNames: [],
    }
    const long = pushPayload(said)
    expect(long.title).toBe('Someone')
    expect(long.body).toBe(`${'a'.repeat(138)}🎉…`)
    expect(pushPayload({ ...said, text: '', fileNames: ['a', 'b', 'c'] }).body).toBe('Sent 3 files')
  })
})

describe('the push service', () => {
  it('R1: posts an encrypted body signed for that service, for a day at most', async () => {
    const r = await room('dm')
    await say(r.ann, r.id, 'hello')
    await runPush()
    const post = posted.find(p => p.endpoint === r.devices.ben.endpoint)
    expect(post?.init).toMatchObject({ method: 'POST', redirect: 'manual' })
    expect(post?.init.signal).toBeInstanceOf(AbortSignal)
    const headers = new Headers(post?.init.headers)
    expect(headers.get('Content-Encoding')).toBe('aes128gcm')
    expect(headers.get('TTL')).toBe('86400')
    expect(headers.get('Urgency')).toBe('high')
    expect(post?.body.length).toBeLessThanOrEqual(4096)

    const [, token = '', k] = headers.get('Authorization')?.match(/^vapid t=(\S+), k=(\S+)$/) ?? []
    const [head = '', claims = '', signature = ''] = token.split('.')
    const { aud, exp, sub } = JSON.parse(new TextDecoder().decode(fromBase64Url(claims)))
    expect(aud).toBe('https://fcm.googleapis.com')
    expect(sub).toBe(testHost.config(env).APP_URL)
    expect(exp - Date.now() / 1000).toBeGreaterThan(0)
    expect(exp - Date.now() / 1000).toBeLessThan(24 * 60 * 60)
    const key = pushKey(testHost.config(env))
    expect(k).toBe(key?.publicKey)
    const verifier = await crypto.subtle.importKey(
      'raw',
      fromBase64Url(k ?? ''),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    )
    expect(
      await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        verifier,
        fromBase64Url(signature),
        utf8.encode(`${head}.${claims}`)
      )
    ).toBe(true)
    expect(await vapidAuthorization(r.devices.ben.endpoint, key as never, 'x')).toContain(`k=${k}`)
  })

  it('R1: encrypts exactly as the example of RFC 8291, appendix A', async () => {
    const serverPublic =
      'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
    const point = fromBase64Url(serverPublic)
    const jwk = {
      kty: 'EC',
      crv: 'P-256',
      x: toBase64Url(point.slice(1, 33)),
      y: toBase64Url(point.slice(33)),
      d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
    }
    const keys = {
      publicKey: await crypto.subtle.importKey('raw', point, ECDH, true, []),
      privateKey: await crypto.subtle.importKey('jwk', jwk, ECDH, false, ['deriveBits']),
    }
    const body = await encryptPush(
      utf8.encode('When I grow up, I want to be a watermelon'),
      {
        p256dh:
          'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      { salt: fromBase64Url('DGv6ra1nlYgDCS1FRnbzlw'), keys }
    )
    expect(toBase64Url(body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
    )
  })

  it('R1: a test reaches the one browser its owner names, and nobody else’s', async () => {
    const r = await room()
    const { ben, cat } = r.devices
    const nonce = crypto.randomUUID()
    const ask = (who: Person, on: Browser) =>
      api(who, 'POST', '/notifications/test', { endpoint: on.endpoint, nonce })
    expect((await ask(r.cat, ben)).status).toBe(404)
    expect((await ask(r.ben, ben)).status).toBe(202)
    await runQueuedJobs(env, db, PUSH_TEST_JOB)
    expect(await received(ben, cat)).toEqual([
      [expect.objectContaining({ title: 'Echo', tag: testTag(nonce) })],
      [],
    ])
  })

  it('R1: a browser the service no longer knows is forgotten; a refusal is not retried', async () => {
    for (const status of [404, 410, 400, 301]) {
      const r = await room('dm')
      answers.set(r.devices.ben.endpoint, status)
      await say(r.ann, r.id, 'hello')
      await runPush()
      const left = (await devicesOf(r.tenantId)).map(row => row.endpoint)
      expect(left.includes(r.devices.ben.endpoint)).toBe(status === 400 || status === 301)
      expect(queued()).toEqual([])
    }
  })

  it('R1: 429, 5xx and a network failure are retried twice, for those browsers alone', async () => {
    for (const failure of [429, 500, 'down'] as const) {
      const r = await room('dm')
      const { ben, cat } = r.devices
      answers.set(ben.endpoint, failure)
      await say(r.ann, r.id, 'hello')
      expect(await deliver(ben, cat)).toEqual([1, 1])
      const [ofBen] = (await devicesOf(r.tenantId)).filter(row => row.userId === r.ben.id)
      for (const [attempt, delaySeconds] of [
        [2, 30],
        [3, 120],
      ]) {
        const [next] = queued()
        expect(delayOf(next)).toBe(delaySeconds)
        expect(next?.body).toMatchObject({ attempt, payload: { deviceIds: [ofBen?.id] } })
        expect(await deliver(ben, cat)).toEqual([1, 0])
      }
      expect(queued()).toEqual([])
    }
  })

  it('R1: more than 100 browsers are sent in parts, a few at a time', async () => {
    const r = await room('dm')
    const template = await browser()
    await db.insert(messagingPushDevices).values(
      Array.from({ length: 101 }, () => ({
        tenantId: r.tenantId,
        userId: r.ben.id,
        endpoint: `https://web.push.apple.com/${crypto.randomUUID()}`,
        ...template.keys,
      }))
    )
    await say(r.ann, r.id, 'hello')
    await runPush()
    expect(posted).toEqual([])
    const sizes = queued().map(m => (m.body as Queued).payload.deviceIds?.length)
    // 101, and ben's and cat's own.
    expect(sizes).toEqual([100, 3])
    await runPush()
    const all = await devicesOf(r.tenantId)
    expect(posted).toHaveLength(103)
    expect(new Set(posted.map(p => p.endpoint)).size).toBe(103)
    expect(
      await db
        .select()
        .from(messagingPushDevices)
        .where(
          inArray(
            messagingPushDevices.id,
            all.map(row => row.id)
          )
        )
    ).toHaveLength(103)
    expect(most).toBeLessThanOrEqual(6)
  })

  it('R1: with no key nothing is queued and nothing fails', async () => {
    const r = await room('dm')
    env = createTestEnv({ WEB_PUSH_PRIVATE_KEY: '' })
    expect((await settings(r.ben)).publicKey).toBeNull()
    await say(r.ann, r.id, 'hello')
    expect(queued()).toEqual([])
  })

  it('R1: a queue that refuses does not fail the send', async () => {
    const r = await room('dm')
    const refuse = async () => {
      throw new Error('queue down')
    }
    env = { ...env, JOBS_QUEUE: { send: refuse, sendBatch: refuse } as unknown as Queue }
    await say(r.ann, r.id, 'hello')
  })

  it('R1: a malformed key is a config error that does not print it', () => {
    const value = Buffer.from('{"kty":"EC","d":"notasecret"}').toString('base64url')
    for (const bad of [value, 'notasecret-value']) {
      let message = ''
      try {
        testHost.config(createTestEnv({ WEB_PUSH_PRIVATE_KEY: bad }))
      } catch (err) {
        message = (err as Error).message
      }
      expect(message).toContain('WEB_PUSH_PRIVATE_KEY')
      expect(message).not.toContain(bad)
    }
  })
})
