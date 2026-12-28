/**
 * Blocking a person: the list, the direct message of the two that closes, and what the blocked person's
 * words no longer reach (`@rocketflare/shared/blocking/index`). Channels and group messages go on.
 */
import { createUploadResponseSchema } from '@rocketflare/kit-contracts/uploads'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import {
  confirmUploadRequest,
  createTestEnv,
  createUploadRequest,
  json,
  linkUserToTenant,
  putUpload,
  request,
  runQueuedJobs,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import {
  blocksSchema,
  DIRECT_MESSAGE_CLOSED,
  DIRECT_MESSAGE_CLOSED_WORDS,
  MESSAGING_BLOCKS_ENTITY,
} from '@rocketflare/shared/blocking/index'
import { channelListResponseSchema, channelSchema } from '@rocketflare/shared/channels/index'
import { CHANNEL_MENTION, personMention } from '@rocketflare/shared/mentions/index'
import { PUSH_MESSAGE_JOB } from '@rocketflare/shared/messaging/index'
import { recentNotificationsSchema } from '@rocketflare/shared/notifications/index'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  messagingBlocks,
  messagingChannelMembers,
  messagingChannels,
  messagingMessages,
} from '@/messaging/db/schema'
import { toBase64Url } from '@/messaging/server/notifications/web-push'
import { conversation, type Person, told, toldAnyone } from './conversation'

const db = setupTestDatabase()
const t = conversation(db)

let env: ReturnType<typeof createTestEnv>
let secret = ''
/** The endpoints a notification was posted to. */
let posted: string[] = []

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ])) as CryptoKeyPair
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  secret = Buffer.from(JSON.stringify(jwk)).toString('base64url')
})

beforeEach(() => {
  env = createTestEnv({ WEB_PUSH_PRIVATE_KEY: secret })
  posted = []
  vi.stubGlobal('fetch', async (input: string) => {
    posted.push(String(input))
    return new Response(null, { status: 201 })
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const call = (who: Person, method: string, path: string, body?: unknown) =>
  t.call(who, method, `/api/messaging${path}`, body, env)

const block = (who: Person, target: { id: string }) => call(who, 'PUT', `/blocks/${target.id}`)
const unblock = (who: Person, target: { id: string }) => call(who, 'DELETE', `/blocks/${target.id}`)

async function blocked(who: Person) {
  const res = await call(who, 'GET', '/blocks')
  expect(res.status).toBe(200)
  return blocksSchema.parse(await json(res)).items.map(p => p.id)
}

const start = (who: Person, ...others: Person[]) =>
  call(who, 'POST', '/direct-messages', { userIds: others.map(p => p.id) })

async function dm(who: Person, ...others: Person[]) {
  const res = await start(who, ...others)
  expect(res.status).toBeLessThan(300)
  return channelSchema.parse(await json(res)).id
}

const say = (who: Person, channelId: string, body = 'hello', rootId?: string) =>
  t.send(who, channelId, body, rootId, env)

const code = async (res: Response) => [res.status, (await json<{ code?: string }>(res)).code]

async function closed(res: Response) {
  expect(res.status).toBe(403)
  expect(await json(res)).toMatchObject({
    error: DIRECT_MESSAGE_CLOSED_WORDS,
    statusCode: 403,
    code: DIRECT_MESSAGE_CLOSED,
  })
}

const note = { name: 'note.txt', type: 'text/plain', bytes: new TextEncoder().encode('a note') }

/** Every way of writing in a conversation, on a message of the caller's own. */
const writes = (who: Person, channelId: string, own: string) => [
  () => t.post(who, channelId, 'again', undefined, env),
  () => t.post(who, channelId, 'a reply', own, env),
  () => call(who, 'PATCH', `/channels/${channelId}/messages/${own}`, { body: 'changed' }),
  () =>
    call(who, 'PUT', `/channels/${channelId}/messages/${own}/reactions`, { emoji: '👍', on: true }),
  () => call(who, 'POST', `/channels/${channelId}/typing`, {}),
  () => createUploadRequest(env, who.headers, 'messaging.file', note, { channelId, name: 'n.txt' }),
]

async function register(who: Person) {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
    'deriveBits',
  ])) as CryptoKeyPair
  const point = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer
  const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`
  const keys = {
    p256dh: toBase64Url(point),
    auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16))),
  }
  const res = await call(who, 'POST', '/notifications/devices', { endpoint, keys })
  expect(res.status).toBe(204)
  return endpoint
}

/** Run the queued notifications: who of these endpoints got how many. */
async function pushed(...endpoints: string[]) {
  await runQueuedJobs(env, db, PUSH_MESSAGE_JOB)
  const counts = endpoints.map(one => posted.filter(to => to === one).length)
  posted = []
  stubs(env).queue.messages.length = 0
  return counts
}

const mentioned = async (who: Person, channelId: string) => {
  const list = await t.mentions(who)
  const channels = channelListResponseSchema.parse(await json(await call(who, 'GET', '/channels')))
  const badge = await json<{ unreadCount: number }>(await call(who, 'GET', '/mentions/unread'))
  return {
    bodies: list.items.filter(i => i.channel.id === channelId).map(i => i.message.body),
    total: list.pagination.total,
    unread: list.unreadCount,
    badge: badge.unreadCount,
    inChannel: channels.items.find(c => c.id === channelId)?.unreadMentions,
  }
}

describe('the list', () => {
  it('R1: blocking and unblocking, twice over, told to the caller alone', async () => {
    const w = await t.workspace()
    expect(await blocked(w.ann)).toEqual([])
    expect((await block(w.ann, w.ben)).status).toBe(204)
    expect((await block(w.ann, w.ben)).status).toBe(204)
    expect(await blocked(w.ann)).toEqual([w.ben.id])
    // The person blocked is told nothing, and has nobody on their own list.
    expect(await blocked(w.ben)).toEqual([])
    expect(told(env, MESSAGING_BLOCKS_ENTITY)).toEqual([w.ann.id])
    expect(toldAnyone(env)).toEqual([w.ann.id])

    expect((await unblock(w.ann, w.ben)).status).toBe(204)
    expect((await unblock(w.ann, w.ben)).status).toBe(204)
    expect(await blocked(w.ann)).toEqual([])
    expect(toldAnyone(env)).toEqual([w.ann.id])
  })

  it('R1: nobody blocks themselves or Echo', async () => {
    const w = await t.workspace()
    expect(await code(await block(w.ann, w.ann))).toEqual([400, 'cannot_block_yourself'])
    expect((await block(w.ann, { id: w.ann.id.toUpperCase() })).status).toBe(400)
    // Echo is no person of the workspace: there is no id that is its.
    expect((await block(w.ann, { id: crypto.randomUUID() })).status).toBe(404)
    expect(await blocked(w.ann)).toEqual([])
  })

  it('R4: only a person of the workspace can block or be blocked', async () => {
    const [a, b] = [await t.workspace(), await t.workspace()]
    const support = await t.person(a.tenantId, 'support', true)
    for (const other of [b.ben, support, await t.person(a.tenantId, null)])
      expect((await block(a.ann, other)).status).toBe(404)
    expect((await block(support, a.ann)).status).toBe(403)
    expect((await call(support, 'GET', '/blocks')).status).toBe(403)
    expect((await request('/api/messaging/blocks', {}, { env })).status).toBe(401)
  })

  it('R1: a block in one workspace is nothing in another', async () => {
    const [a, b] = [await t.workspace(), await t.workspace()]
    await linkUserToTenant(db, a.ben.id, b.tenantId, 'member')
    await block(a.ann, a.ben)
    expect(await blocked(b.ann)).toEqual([])
    const rows = await db
      .select()
      .from(messagingBlocks)
      .where(eq(messagingBlocks.tenantId, b.tenantId))
    expect(rows).toEqual([])
  })
})

describe('the direct message of the two', () => {
  it('R1: neither writes there, in any way, and what was said can still be read', async () => {
    const w = await t.workspace()
    const id = await dm(w.ann, w.ben)
    const hers = await say(w.ann, id, 'from ann')
    const his = await say(w.ben, id, 'from ben')
    await block(w.ann, w.ben)

    for (const [who, own] of [
      [w.ann, hers.id],
      [w.ben, his.id],
    ] as const) {
      for (const write of writes(who, id, own)) {
        const res = await write()
        // An upload is refused when it is asked for.
        await closed(res)
      }
      expect((await t.page(who, id)).items.map(m => m.body)).toEqual(['from ann', 'from ben'])
      expect(await t.view(who, id)).toMatchObject({ isMember: true })
      // Opening it again is only reading it.
      expect((await start(who, who === w.ann ? w.ben : w.ann)).status).toBe(200)
    }
    const stored = await db
      .select({ body: messagingMessages.body })
      .from(messagingMessages)
      .where(eq(messagingMessages.channelId, id))
    expect(stored.map(m => m.body).sort()).toEqual(['from ann', 'from ben'])

    await unblock(w.ann, w.ben)
    await say(w.ben, id, 'open again')
  })

  it('R1: a retry of what was sent before the block is answered, not refused', async () => {
    const w = await t.workspace()
    const id = await dm(w.ann, w.ben)
    const body = { clientId: crypto.randomUUID(), body: 'once' }
    expect((await call(w.ben, 'POST', `/channels/${id}/messages`, body)).status).toBe(201)
    await block(w.ann, w.ben)
    expect((await call(w.ben, 'POST', `/channels/${id}/messages`, body)).status).toBe(200)
  })

  it('R1: a file on its way when the block is made is not taken in', async () => {
    const w = await t.workspace()
    const id = await dm(w.ann, w.ben)
    const fields = { channelId: id, name: 'n.txt' }
    const asked = await createUploadRequest(env, w.ben.headers, 'messaging.file', note, fields)
    const ticket = createUploadResponseSchema.parse(await json(asked))
    expect((await putUpload(env, ticket, note.bytes)).status).toBe(200)
    await block(w.ann, w.ben)
    await closed(await confirmUploadRequest(env, w.ben.headers, ticket.uploadId))
  })

  it('R1: neither starts one, and none is left behind', async () => {
    const w = await t.workspace()
    await block(w.ann, w.ben)
    await closed(await start(w.ann, w.ben))
    await closed(await start(w.ben, w.ann))
    const rows = await db
      .select()
      .from(messagingChannels)
      .where(and(eq(messagingChannels.tenantId, w.tenantId), eq(messagingChannels.kind, 'dm')))
    expect(rows).toEqual([])
  })

  it('R1: one the caller would be put back into stays closed', async () => {
    const w = await t.workspace()
    const id = await dm(w.ann, w.ben)
    await t.leave(id, w.ben)
    await block(w.ann, w.ben)
    await closed(await start(w.ben, w.ann))
    const members = await db
      .select({ userId: messagingChannelMembers.userId })
      .from(messagingChannelMembers)
      .where(eq(messagingChannelMembers.channelId, id))
    expect(members).toEqual([{ userId: w.ann.id }])
  })

  it('R1: a private answer of Echo there cannot be shown to the other', async () => {
    const w = await t.workspace()
    const id = await dm(w.ann, w.ben)
    const question = await say(w.ann, id, 'a question')
    const answer = await say(w.ann, id, 'an answer')
    await db
      .update(messagingMessages)
      .set({
        authorUserId: null,
        echoState: 'answered',
        echoQuestionId: question.id,
        privateToUserId: w.ann.id,
      })
      .where(eq(messagingMessages.id, answer.id))
    await block(w.ben, w.ann)
    await closed(await call(w.ann, 'POST', `/channels/${id}/messages/${answer.id}/show`))
  })

  it('R1: group messages and channels go on for both', async () => {
    const w = await t.workspace()
    const group = await dm(w.ann, w.ben, w.cat)
    const open = await t.channel(w.tenantId, 'public', [w.ann, w.ben])
    const closedRoom = await t.channel(w.tenantId, 'private', [w.ann, w.ben])
    await block(w.ann, w.ben)
    for (const id of [group, open, closedRoom])
      for (const who of [w.ann, w.ben]) {
        const sent = await say(who, id)
        expect((await call(who, 'POST', `/channels/${id}/typing`, {})).status).toBe(204)
        const react = `/channels/${id}/messages/${sent.id}/reactions`
        expect((await call(who, 'PUT', react, { emoji: '👍', on: true })).status).toBe(200)
      }
    // A new group of the two and a third is started as ever.
    await dm(w.ben, w.ann, w.admin)
  })
})

describe('what the blocked person writes', () => {
  it('R1: notifies the blocker nowhere, in a browser or the desktop app', async () => {
    const w = await t.workspace()
    const id = await t.channel(w.tenantId, 'public', [w.ann, w.ben, w.cat])
    const group = await dm(w.ann, w.ben, w.cat)
    const [ann, cat] = [await register(w.ann), await register(w.cat)]
    const root = await say(w.ann, id, 'a thread')
    await pushed()
    const level = await call(w.ann, 'PUT', `/channels/${id}/notify`, { level: 'all' })
    expect(level.status).toBeLessThan(300)
    await block(w.ann, w.ben)

    const to = personMention(w.ann.id)
    for (const [channelId, body, rootId, catGets] of [
      [id, 'to all messages', undefined, 0],
      [id, `${to} ${personMention(w.cat.id)}`, undefined, 1],
      [id, CHANNEL_MENTION, undefined, 1],
      [id, 'a reply', root.id, 0],
      [group, 'in the group', undefined, 1],
    ] as const) {
      await say(w.ben, channelId, body, rootId)
      expect(await pushed(ann, cat), body).toEqual([0, catGets])
    }
    const recent = async (who: Person) => {
      const res = await call(who, 'GET', `/notifications/recent?channels=${id},${group}`)
      return recentNotificationsSchema.parse(await json(res)).items
    }
    expect(await recent(w.ann)).toEqual([])
    expect((await recent(w.cat)).length).toBeGreaterThan(0)

    // The other way about, Ben hears Ann: only the blocker's side is quiet.
    const ben = await register(w.ben)
    await say(w.ann, group, 'from ann')
    expect(await pushed(ben)).toEqual([1])
  })

  it('R1: their mention, @channel too, is out of Mentions and its counts until unblocked', async () => {
    const w = await t.workspace()
    const id = await t.channel(w.tenantId, 'public', [w.ann, w.ben, w.cat])
    const named = personMention(w.ann.id)
    await say(w.ben, id, named)
    await say(w.ben, id, CHANNEL_MENTION)
    await say(w.cat, id, `${named} from cat`)
    await block(w.ann, w.ben)
    await say(w.ben, id, `${named} later`)

    expect(await mentioned(w.ann, id)).toEqual({
      bodies: [`${named} from cat`],
      total: 1,
      unread: 1,
      badge: 1,
      inChannel: 1,
    })
    // Ben's own list is as it was.
    await say(w.ann, id, personMention(w.ben.id))
    expect((await mentioned(w.ben, id)).unread).toBe(1)

    await unblock(w.ann, w.ben)
    expect(await mentioned(w.ann, id)).toMatchObject({ total: 4, badge: 4, inChannel: 4 })
  })
})

describe('leaving the workspace', () => {
  it('R1: forgets their blocks both ways, and coming back starts clean', async () => {
    const w = await t.workspace()
    const id = await dm(w.ann, w.ben)
    await block(w.ann, w.ben)
    await block(w.ben, w.cat)
    await block(w.cat, w.ann)
    await db
      .delete(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, w.ben.id)))
    expect(await blocked(w.ann)).toEqual([])
    expect(await blocked(w.cat)).toEqual([w.ann.id])

    await linkUserToTenant(db, w.ben.id, w.tenantId, 'member')
    expect(await blocked(w.ann)).toEqual([])
    expect((await start(w.ben, w.ann)).status).toBe(200)
    await say(w.ben, id, 'back')
  })
})
