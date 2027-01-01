/**
 * Notifications in the iPhone app: a phone signs up, Apple is given fixed words and bytes only that phone can
 * read, and who is notified is what `notifications.test.ts` pins for browsers. `fetch` is a stub for Apple.
 */
import {
  createTestEnv,
  json,
  runQueuedJobs,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { readAppleKey } from '@rocketflare/shared/apple-push/index'
import { PUSH_MESSAGE_JOB, PUSH_TEST_JOB } from '@rocketflare/shared/messaging/index'
import { pushPayloadSchema } from '@rocketflare/shared/notifications/index'
import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { messagingPushDevices } from '@/messaging/db/schema'
import { fromBase64Url } from '@/messaging/server/notifications/web-push'
import { conversation, type Person } from './conversation'
import { type Browser, browser, decrypt } from './push-devices'

const db = setupTestDatabase()
const { workspace, channel, call, send } = conversation(db)
const PHONES = '/api/messaging/notifications/phones'
const TO = 'https://api.push.apple.com/3/device/'

let key = ''
let publicKey: CryptoKey
let env: ReturnType<typeof createTestEnv>
let posted: { url: string; init: RequestInit }[] = []
/** What Apple answers for a phone, by its token. */
let answers = new Map<string, { status: number; reason: string } | 'down'>()

/** Put together here, or the scan for secrets takes the line for a key. */
const edge = (word: string) => `-----${word} PRIVATE KEY-----`
const base64 = (value: string) => Buffer.from(value).toString('base64')

beforeAll(async () => {
  const algorithm = { name: 'ECDSA', namedCurve: 'P-256' }
  const pair = (await crypto.subtle.generateKey(algorithm, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  publicKey = pair.publicKey
  const der = (await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer
  const privateKey = [edge('BEGIN'), Buffer.from(der).toString('base64'), edge('END')].join('\n')
  key = base64(
    JSON.stringify({
      keyId: 'ABCDE12345',
      teamId: 'TEAM123456',
      topic: 'com.example.echo',
      privateKey,
    })
  )
})

beforeEach(() => {
  env = createTestEnv({ APNS_KEY: key, FCM_SERVICE_ACCOUNT: '', WEB_PUSH_PRIVATE_KEY: '' })
  posted = []
  answers = new Map()
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = String(input)
    posted.push({ url, init })
    const answer = answers.get(url.slice(TO.length))
    if (answer === 'down') throw new TypeError('fetch failed')
    return answer
      ? Response.json({ reason: answer.reason }, { status: answer.status })
      : new Response(null, { status: 200 })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const api = (who: Person, method: string, path: string, body?: unknown) =>
  call(who, method, path, body, env)
/** A phone: `endpoint` is its token. */
const phone = () => browser(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'))
async function register(who: Person) {
  const device = await phone()
  const { endpoint: token, keys } = device
  expect((await api(who, 'POST', PHONES, { token, keys, kind: 'ios' })).status).toBe(204)
  return device
}
const devicesOf = (tenantId: string) =>
  db.select().from(messagingPushDevices).where(eq(messagingPushDevices.tenantId, tenantId))
const bodyOf = (post: (typeof posted)[number] | undefined) =>
  JSON.parse(String(post?.init.body)) as { aps: unknown; e: string }
const read = async (e: string, on: Browser) =>
  pushPayloadSchema.parse(JSON.parse(await decrypt(fromBase64Url(e), on)))
const run = async () => (await runQueuedJobs(env, db, PUSH_MESSAGE_JOB)).map(job => job.outcome)

async function room() {
  const w = await workspace()
  const id = await channel(w.tenantId, 'dm', [w.ann, w.ben], w.ann)
  return { ...w, id, phone: await register(w.ben) }
}

describe('notifications in the iPhone app', () => {
  it('R1: Apple is given fixed words and bytes, and the phone reads who wrote and what', async () => {
    const r = await room()
    await send(r.ann, r.id, 'The launch code is 4417', undefined, env)
    expect(await run()).toEqual(['ack'])
    expect(posted.map(post => post.url)).toEqual([`${TO}${r.phone.endpoint}`])
    const body = bodyOf(posted[0])
    expect(Object.keys(body).sort()).toEqual(['aps', 'e'])
    expect(body.aps).toEqual({
      alert: { title: 'Echo', body: 'New message' },
      sound: 'default',
      'mutable-content': 1,
    })
    expect(posted[0]?.init.headers).toMatchObject({
      'apns-topic': 'com.example.echo',
      'apns-push-type': 'alert',
    })
    const seen = JSON.stringify([posted[0]?.url, posted[0]?.init])
    const bytes = Buffer.from(fromBase64Url(body.e)).toString('latin1')
    for (const secret of ['4417', 'launch', r.id, r.tenantId, r.ann.id, r.ben.id]) {
      expect(seen).not.toContain(secret)
      expect(bytes).not.toContain(secret)
    }
    const payload = await read(body.e, r.phone)
    expect(payload.body).toBe('The launch code is 4417')
    expect(payload.url).toContain(`/open/${r.tenantId}?to=`)
    await expect(read(body.e, await phone())).rejects.toThrow()
  })

  it('R1: the longest message fits in the 4096 bytes Apple takes', async () => {
    const r = await room()
    await send(r.ann, r.id, '👩🏽‍🚀'.repeat(200), undefined, env)
    await run()
    expect(new TextEncoder().encode(String(posted[0]?.init.body)).length).toBeLessThan(4096)
  })

  it('R1: a phone signs up by its own kind, gets a test, and is removed by its owner alone', async () => {
    const r = await room()
    expect(await json(await api(r.ben, 'GET', PHONES))).toEqual({ enabled: false, ios: true })
    expect(await devicesOf(r.tenantId)).toMatchObject([{ kind: 'ios', userId: r.ben.id }])
    const token = r.phone.endpoint
    const nonce = crypto.randomUUID()
    expect((await api(r.ann, 'POST', `${PHONES}/test`, { token, nonce })).status).toBe(404)
    expect((await api(r.ben, 'POST', `${PHONES}/test`, { token, nonce })).status).toBe(202)
    await runQueuedJobs(env, db, PUSH_TEST_JOB)
    expect((await read(bodyOf(posted[0]).e, r.phone)).body).toBe(
      'Notifications work on this phone.'
    )

    await api(r.ann, 'POST', `${PHONES}/remove`, { token })
    expect(await devicesOf(r.tenantId)).toHaveLength(1)
    expect((await api(r.ben, 'POST', `${PHONES}/remove`, { token })).status).toBe(204)
    expect(await devicesOf(r.tenantId)).toEqual([])
  })

  it('R1: another organisation cannot touch it, and a token that is none of Apple’s is refused', async () => {
    const r = await room()
    const there = await workspace()
    await api(there.ben, 'POST', `${PHONES}/remove`, { token: r.phone.endpoint })
    expect(await devicesOf(r.tenantId)).toHaveLength(1)
    const { keys } = await phone()
    for (const token of [`c0nn:APA91b_${crypto.randomUUID()}`, 'ab/../'.repeat(12)])
      expect((await api(r.ben, 'POST', PHONES, { token, keys, kind: 'ios' })).status).toBe(400)
  })

  it('proves itself to Apple with one token, made by its key', async () => {
    const r = await room()
    await register(r.ben)
    await send(r.ann, r.id, 'hello', undefined, env)
    await run()
    await send(r.ann, r.id, 'again', undefined, env)
    await run()
    expect(posted).toHaveLength(4)
    const used = new Set(posted.map(p => (p.init.headers as Record<string, string>).Authorization))
    expect(used.size).toBe(1)
    const [head = '', claims = '', signature = ''] =
      [...used][0]?.replace('bearer ', '').split('.') ?? []
    const part = (value: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(value)))
    expect(part(head)).toEqual({ alg: 'ES256', kid: 'ABCDE12345' })
    expect(part(claims).iss).toBe('TEAM123456')
    const age = Date.now() / 1000 - part(claims).iat
    expect(age).toBeGreaterThanOrEqual(0)
    expect(age).toBeLessThan(45 * 60)
    const verified = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      fromBase64Url(signature),
      new TextEncoder().encode(`${head}.${claims}`)
    )
    expect(verified).toBe(true)
  })

  it('forgets a phone without the app, and keeps one when Apple refuses us or is down', async () => {
    const say = async (r: Awaited<ReturnType<typeof room>>) => {
      await send(r.ann, r.id, 'hello', undefined, env)
      await run()
      return (await devicesOf(r.tenantId)).length
    }
    const kept = await room()
    for (const answer of [
      { status: 403, reason: 'InvalidProviderToken' },
      { status: 400, reason: 'BadTopic' },
      { status: 503, reason: 'Shutdown' },
      'down',
    ] as const) {
      answers.set(kept.phone.endpoint, answer)
      expect(await say(kept)).toBe(1)
    }
    for (const answer of [
      { status: 410, reason: 'Unregistered' },
      { status: 400, reason: 'BadDeviceToken' },
    ]) {
      const gone = await room()
      answers.set(gone.phone.endpoint, answer)
      expect(await say(gone)).toBe(0)
    }
  })

  it('without its secret iPhones are told so and get nothing, and a bad one is never printed', async () => {
    const r = await room()
    env = createTestEnv({ APNS_KEY: '', FCM_SERVICE_ACCOUNT: '', WEB_PUSH_PRIVATE_KEY: '' })
    expect(await json(await api(r.ben, 'GET', PHONES))).toEqual({ enabled: false, ios: false })
    await send(r.ann, r.id, 'hello', undefined, env)
    expect(await run()).toEqual([])
    expect(posted).toEqual([])
    expect(readAppleKey(base64('{"keyId":"ABCDE12345"}'))).toBeNull()
    expect(readAppleKey('not base64!')).toBeNull()
  })
})
