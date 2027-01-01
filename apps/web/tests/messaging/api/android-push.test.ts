/**
 * Notifications in the Android app: a phone signs up, Google is given bytes only that phone can read,
 * and who is notified is what `notifications.test.ts` pins for browsers. `fetch` is a stub for Google.
 */
import {
  createTestEnv,
  json,
  request,
  runQueuedJobs,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { readFcmAccount } from '@rocketflare/shared/android-push/index'
import { PUSH_MESSAGE_JOB, PUSH_TEST_JOB } from '@rocketflare/shared/messaging/index'
import { pushPayloadSchema } from '@rocketflare/shared/notifications/index'
import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { messagingPushDevices } from '@/messaging/db/schema'
import { fromBase64Url } from '@/messaging/server/notifications/web-push'
import { conversation, type Person } from './conversation'
import { type Browser, browser, decrypt } from './push-devices'

const db = setupTestDatabase()
const { person, workspace, channel, leave, call, send } = conversation(db)
const PHONES = '/api/messaging/notifications/phones'
const SEND = 'https://fcm.googleapis.com/v1/projects/echo-test/messages:send'
const SIGN_IN = 'https://oauth2.googleapis.com/token'

let account = ''
let publicKey: CryptoKey
let env: ReturnType<typeof createTestEnv>
let posted: { url: string; init: RequestInit }[] = []
/** What Google answers for a phone, by its token, and to our own sign-in. */
let answers = new Map<string, number | 'down'>()

/** Put together here, or the scan for secrets takes the line for a key. */
const edge = (word: string) => `-----${word} PRIVATE KEY-----`
const base64 = (value: string) => Buffer.from(value).toString('base64')

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair
  publicKey = pair.publicKey
  const der = (await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer
  const lines =
    Buffer.from(der)
      .toString('base64')
      .match(/.{1,64}/g) ?? []
  account = base64(
    JSON.stringify({
      project_id: 'echo-test',
      client_email: 'push@echo-test.example.com',
      private_key: [edge('BEGIN'), ...lines, edge('END'), ''].join('\n'),
    })
  )
})

beforeEach(() => {
  env = createTestEnv({ FCM_SERVICE_ACCOUNT: account, WEB_PUSH_PRIVATE_KEY: '' })
  posted = []
  answers = new Map()
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = String(input)
    posted.push({ url, init })
    if (url === SIGN_IN) {
      const status = answers.get(SIGN_IN) ?? 200
      if (status === 'down') throw new TypeError('fetch failed')
      return Response.json(status === 200 ? { access_token: 'from-google' } : {}, { status })
    }
    const answer = answers.get(messageOf(init).token) ?? 200
    if (answer === 'down') throw new TypeError('fetch failed')
    return Response.json({}, { status: answer })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

interface Message {
  token: string
  data: Record<string, string>
  android: { priority: string; ttl: string }
}
const messageOf = (init: RequestInit) =>
  (JSON.parse(String(init.body)) as { message: Message }).message

const api = (who: Person, method: string, path: string, body?: unknown) =>
  call(who, method, path, body, env)
/** A phone: `endpoint` is its token. */
const phone = () => browser(`c0nn:APA91b_${crypto.randomUUID()}`)
async function register(who: Person, on?: Browser) {
  const device = on ?? (await phone())
  const { endpoint: token, keys } = device
  expect((await api(who, 'POST', PHONES, { token, keys })).status).toBe(204)
  return device
}
const devicesOf = (tenantId: string) =>
  db.select().from(messagingPushDevices).where(eq(messagingPushDevices.tenantId, tenantId))
const sent = () => posted.filter(post => post.url === SEND).map(post => messageOf(post.init))
const read = async (message: Message, on: Browser) =>
  pushPayloadSchema.parse(JSON.parse(await decrypt(fromBase64Url(message.data.e ?? ''), on)))
const run = async () => (await runQueuedJobs(env, db, PUSH_MESSAGE_JOB)).map(job => job.outcome)

async function room() {
  const w = await workspace()
  const id = await channel(w.tenantId, 'dm', [w.ann, w.ben], w.ann)
  return { ...w, id, phone: await register(w.ben) }
}

describe('notifications in the Android app', () => {
  it('R1: Google is given nothing it can read, and the phone reads who wrote and what', async () => {
    const r = await room()
    await send(r.ann, r.id, 'The launch code is 4417', undefined, env)
    expect(await run()).toEqual(['ack'])

    const [message, ...others] = sent()
    if (!message) throw new Error('nothing was sent')
    expect(others).toEqual([])
    expect(message.token).toBe(r.phone.endpoint)
    // No `notification`, and one field of bytes.
    expect(Object.keys(message).sort()).toEqual(['android', 'data', 'token'])
    expect(Object.keys(message.data)).toEqual(['e'])
    expect(message.android.priority).toBe('HIGH')
    const seen = JSON.stringify(posted.map(post => [post.url, post.init]))
    const bytes = Buffer.from(fromBase64Url(message.data.e ?? '')).toString('latin1')
    for (const secret of ['4417', 'launch', r.id, r.tenantId, r.ann.id, r.ben.id]) {
      expect(seen).not.toContain(secret)
      expect(bytes).not.toContain(secret)
    }

    const payload = await read(message, r.phone)
    expect(payload.body).toBe('The launch code is 4417')
    expect(payload.url).toContain(`/open/${r.tenantId}?to=`)
    await expect(read(message, await phone())).rejects.toThrow()
  })

  it('R2: a phone signs up, gets a test, and is removed by its owner alone', async () => {
    const r = await room()
    expect(await json(await api(r.ben, 'GET', PHONES))).toEqual({ enabled: true, ios: false })
    const token = r.phone.endpoint
    const nonce = crypto.randomUUID()
    expect((await api(r.ann, 'POST', `${PHONES}/test`, { token, nonce })).status).toBe(404)
    expect((await api(r.ben, 'POST', `${PHONES}/test`, { token, nonce })).status).toBe(202)
    await runQueuedJobs(env, db, PUSH_TEST_JOB)
    const [test] = sent()
    if (!test) throw new Error('no test was sent')
    expect((await read(test, r.phone)).body).toBe('Notifications work on this phone.')

    await api(r.ann, 'POST', `${PHONES}/remove`, { token })
    expect(await devicesOf(r.tenantId)).toMatchObject([{ kind: 'android', userId: r.ben.id }])
    expect((await api(r.ben, 'POST', `${PHONES}/remove`, { token })).status).toBe(204)
    expect(await devicesOf(r.tenantId)).toEqual([])
  })

  it('R2: whoever signs in on the phone next has it, and another organisation cannot touch it', async () => {
    const r = await room()
    await register(r.ann, r.phone)
    expect(await devicesOf(r.tenantId)).toMatchObject([{ userId: r.ann.id }])
    const there = await workspace()
    await register(there.ben, r.phone)
    await api(there.ben, 'POST', `${PHONES}/remove`, { token: r.phone.endpoint })
    expect(await devicesOf(r.tenantId)).toMatchObject([{ userId: r.ann.id }])
  })

  it('R2: needs a session, membership, and a token that is no address', async () => {
    const w = await workspace()
    expect((await request(PHONES, {}, { env })).status).toBe(401)
    const { endpoint: token, keys } = await phone()
    const visitor = await person(w.tenantId, null, true)
    expect((await api(visitor, 'POST', PHONES, { token, keys })).status).toBeGreaterThanOrEqual(400)
    const address = 'https://fcm.googleapis.com/fcm/send/0123456789012345678901234567890123'
    expect((await api(w.ann, 'POST', PHONES, { token: address, keys })).status).toBe(400)
    expect(await devicesOf(w.tenantId)).toEqual([])
  })

  it('R2: nothing once muted, read or gone from the conversation', async () => {
    const r = await room()
    await api(r.ben, 'PUT', `/api/messaging/channels/${r.id}/notify`, { level: 'muted' })
    await send(r.ann, r.id, 'one', undefined, env)
    await run()
    await api(r.ben, 'PUT', `/api/messaging/channels/${r.id}/notify`, { level: 'all' })
    await send(r.ann, r.id, 'two', undefined, env)
    await leave(r.id, r.ben)
    await run()
    expect(sent()).toEqual([])
  })

  it('signs in to Google once for all phones, by a token its key made', async () => {
    const r = await room()
    await register(r.ben)
    await send(r.ann, r.id, 'hello', undefined, env)
    await run()
    expect(sent()).toHaveLength(2)
    const signIns = posted.filter(post => post.url === SIGN_IN)
    expect(signIns).toHaveLength(1)
    const assertion = new URLSearchParams(String(signIns[0]?.init.body)).get('assertion') ?? ''
    const [head = '', claims = '', signature = ''] = assertion.split('.')
    const verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      fromBase64Url(signature),
      new TextEncoder().encode(`${head}.${claims}`)
    )
    expect(verified).toBe(true)
    const bearer = posted.find(post => post.url === SEND)?.init.headers
    expect(bearer).toMatchObject({ Authorization: 'Bearer from-google' })
  })

  it('forgets a phone without the app, and keeps one when Google refuses us or is down', async () => {
    const r = await room()
    const say = async () => {
      await send(r.ann, r.id, 'hello', undefined, env)
      await run()
    }
    for (const answer of [404, 403, 503, 'down'] as const) {
      answers.set(SIGN_IN, answer)
      await say()
      expect(await devicesOf(r.tenantId)).toHaveLength(1)
    }
    answers.delete(SIGN_IN)
    answers.set(r.phone.endpoint, 403)
    await say()
    expect(await devicesOf(r.tenantId)).toHaveLength(1)
    answers.set(r.phone.endpoint, 404)
    await say()
    expect(await devicesOf(r.tenantId)).toEqual([])
  })

  it('without its secret phones are told so and get nothing, and a bad one is never printed', async () => {
    const r = await room()
    env = createTestEnv({ FCM_SERVICE_ACCOUNT: '', WEB_PUSH_PRIVATE_KEY: '' })
    expect(await json(await api(r.ben, 'GET', PHONES))).toEqual({ enabled: false, ios: false })
    await send(r.ann, r.id, 'hello', undefined, env)
    expect(await run()).toEqual([])
    expect(posted).toEqual([])
    expect(readFcmAccount(base64('{"project_id":"echo-test"}'))).toBeNull()
    expect(readFcmAccount('not base64!')).toBeNull()
  })
})
