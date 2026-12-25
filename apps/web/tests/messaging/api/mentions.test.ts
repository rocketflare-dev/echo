/** Mentions over the real app: whom they reach, who may use `@channel`, and reading them. */
import { createTestEnv, json, setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import { channelListResponseSchema } from '@rocketflare/shared/channels/index'
import { CHANNEL_MENTION, personMention } from '@rocketflare/shared/mentions/index'
import { sentMessageSchema } from '@rocketflare/shared/messages/index'
import {
  MESSAGING_CHANNELS_ENTITY,
  MESSAGING_MENTIONS_ENTITY,
  MESSAGING_THREADS_ENTITY,
} from '@rocketflare/shared/messaging/index'
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { messagingMentions } from '@/messaging/db/schema'
import { conversation, ids, type Person, told, toldAnyone } from './conversation'

const db = setupTestDatabase()
const t = conversation(db)

let a: Awaited<ReturnType<typeof t.workspace>>
let b: Awaited<ReturnType<typeof t.workspace>>
beforeAll(async () => {
  a = await t.workspace()
  b = await t.workspace()
})

const at = (who: Person) => personMention(who.id)
const channel = (kind: 'public' | 'private' | 'dm', members: Person[], createdBy?: Person) =>
  t.channel(a.tenantId, kind, members, createdBy)
const code = async (res: Response) => [res.status, (await json<{ code?: string }>(res)).code]
const read = (
  who: Person,
  channelId: string,
  seq: number,
  env?: ReturnType<typeof createTestEnv>
) => t.call(who, 'POST', t.url(channelId, 'read'), { seq }, env)
const edit = async (
  who: Person,
  channelId: string,
  id: string,
  body: string,
  env = createTestEnv()
) => {
  const res = await t.call(who, 'PATCH', t.url(channelId, `messages/${id}`), { body }, env)
  expect(res.status).toBe(200)
  return sentMessageSchema.parse(await json(res))
}
const add = (who: Person, channelId: string, added: Person, env = createTestEnv()) =>
  t.call(who, 'POST', t.url(channelId, 'members'), { userIds: [added.id] }, env)

/** What of the caller's list is in this channel: `[body, viaChannel, unread]`. */
const listed = async (who: Person, channelId: string) =>
  (await t.mentions(who)).items
    .filter(i => i.channel.id === channelId)
    .map(i => [i.message.body, i.viaChannel, i.unread])

const unreadMentions = async (who: Person, channelId: string) =>
  (await t.view(who, channelId)).unreadMentions

describe('mentioning', () => {
  it('R3: a person mentioned by name, or by @channel, finds it in Mentions', async () => {
    const id = await channel('public', [a.ann, a.ben, a.cat])
    const env = createTestEnv()
    const named = await t.send(a.ann, id, `hi ${at(a.ben)} and ${at(a.ann)}`, undefined, env)
    expect(named.mentions.map(m => m.id).sort()).toEqual(ids(a.ann, a.ben))
    expect(named.notInChannel).toEqual([])
    expect(told(env, MESSAGING_MENTIONS_ENTITY)).toEqual([a.ben.id])
    const all = `${CHANNEL_MENTION} ${at(a.ben)}`
    await t.send(a.ann, id, all)

    expect(await listed(a.ben, id)).toEqual([
      [all, false, true],
      [named.body, false, true],
    ])
    expect(await listed(a.cat, id)).toEqual([[all, true, true]])
    expect(await listed(a.ann, id)).toEqual([])
    expect(await unreadMentions(a.ben, id)).toBe(2)
    const list = channelListResponseSchema.parse(
      await json(await t.call(a.cat, 'GET', '/api/messaging/channels'))
    )
    expect(list.items.find(c => c.id === id)?.unreadMentions).toBe(1)
  })

  it('R3: reading the channel reads its mentions, even when nothing else moves', async () => {
    const who = await t.person(a.tenantId)
    const id = await channel('public', [a.ann, who])
    const first = await t.send(a.ann, id, `${at(who)} one`)
    await read(who, id, first.seq)
    expect((await t.mentions(who)).unreadCount).toBe(0)
    await edit(a.ann, id, first.id, `${at(who)} one`)
    expect(await listed(who, id)).toEqual([[first.body, false, false]])

    const later = await t.send(who, id, 'mine')
    await edit(a.ann, id, first.id, 'none')
    await edit(a.ann, id, first.id, `${at(who)} again`)
    expect((await t.mentions(who)).unreadCount).toBe(1)
    const env = createTestEnv()
    await read(who, id, later.seq, env)
    expect((await t.mentions(who)).unreadCount).toBe(0)
    expect(told(env, MESSAGING_MENTIONS_ENTITY)).toEqual([who.id])
  })

  it('R3: an edit adds and removes, keeping what was read', async () => {
    const id = await channel('public', [a.ann, a.ben, a.cat])
    const m = await t.send(a.ann, id, at(a.ben))
    await read(a.ben, id, m.seq)
    const env = createTestEnv()
    await edit(a.ann, id, m.id, `${at(a.ben)} ${at(a.cat)}`, env)
    expect(told(env, MESSAGING_MENTIONS_ENTITY)).toEqual([a.cat.id])
    expect((await listed(a.ben, id))[0]?.[2]).toBe(false)
    expect((await listed(a.cat, id))[0]?.[2]).toBe(true)

    const gone = createTestEnv()
    await edit(a.ann, id, m.id, at(a.cat), gone)
    expect(told(gone, MESSAGING_MENTIONS_ENTITY)).toEqual([a.ben.id])
    expect(await listed(a.ben, id)).toEqual([])
  })

  it('R3: a mention in a thread is read with the thread', async () => {
    const id = await channel('public', [a.ann, a.ben])
    const root = await t.send(a.ann, id)
    const env = createTestEnv()
    await t.send(a.ann, id, at(a.ben), root.id, env)
    expect(told(env, MESSAGING_THREADS_ENTITY)).toEqual(ids(a.ann, a.ben))
    expect(await unreadMentions(a.ben, id)).toBe(1)
    await read(a.ben, id, 99)
    expect(await unreadMentions(a.ben, id)).toBe(1)
    await t.call(a.ben, 'POST', t.url(id, `messages/${root.id}/thread/read`), { seq: 1 })
    expect(await unreadMentions(a.ben, id)).toBe(0)
  })
})

describe('@channel', () => {
  async function crowded(size: number) {
    const creator = await t.person(a.tenantId)
    const people = [creator, a.owner, a.admin, a.ann]
    while (people.length < size) people.push(await t.person(a.tenantId))
    return { id: await channel('public', people, creator), creator, size }
  }

  it('R11: anyone in a channel of 50 may use it; above, its creator, owners and admins', async () => {
    const { id, creator } = await crowded(50)
    expect((await t.view(a.ann, id)).canMentionChannel).toBe(true)
    expect((await t.post(a.ann, id, CHANNEL_MENTION)).status).toBe(201)

    await t.join(a.tenantId, id, a.ben)
    for (const [who, may] of [
      [a.ann, false],
      [a.ben, false],
      [creator, true],
      [a.owner, true],
      [a.admin, true],
    ] as const) {
      expect((await t.view(who, id)).canMentionChannel, who.name ?? '').toBe(may)
      const res = await t.post(who, id, CHANNEL_MENTION)
      if (may) expect(res.status).toBe(201)
      else expect(await code(res)).toEqual([403, 'channel_mention_limited'])
    }
    const list = channelListResponseSchema.parse(
      await json(await t.call(a.ann, 'GET', '/api/messaging/channels'))
    )
    expect(list.items.find(c => c.id === id)?.canMentionChannel).toBe(false)
  })

  it('R11: a refusal saves nothing; an edit keeps one already there but cannot add it', async () => {
    const { id } = await crowded(50)
    const before = await t.send(a.ann, id, CHANNEL_MENTION)
    const plain = await t.send(a.ann, id, 'plain')
    await t.join(a.tenantId, id, a.cat)
    const platform = await t.person(a.tenantId, 'member', true)
    await t.join(a.tenantId, id, platform)

    expect((await t.post(platform, id, CHANNEL_MENTION)).status).toBe(403)
    expect((await t.post(a.ann, id, CHANNEL_MENTION)).status).toBe(403)
    expect((await t.page(a.ann, id)).items).toHaveLength(2)
    const res = await t.call(a.ann, 'PATCH', t.url(id, `messages/${plain.id}`), {
      body: CHANNEL_MENTION,
    })
    expect(await code(res)).toEqual([403, 'channel_mention_limited'])

    const env = createTestEnv()
    await edit(a.ann, id, before.id, `${CHANNEL_MENTION} amended`, env)
    expect(told(env, MESSAGING_MENTIONS_ENTITY)).toEqual([])
    expect(await listed(a.cat, id)).toEqual([])
  })
})

describe('someone not in the channel', () => {
  it('R12: only the author is told, and they see it once they are in', async () => {
    const who = await t.person(a.tenantId)
    const id = await channel('private', [a.ann, a.ben])
    const env = createTestEnv()
    const m = await t.send(a.ann, id, `ask ${at(who)}`, undefined, env)
    expect(m.notInChannel).toEqual([{ id: who.id, name: who.name }])
    expect(toldAnyone(env)).toEqual(ids(a.ann, a.ben))
    expect((await t.mentions(who)).items).toEqual([])
    expect((await t.mentions(who)).unreadCount).toBe(0)
    expect((await t.page(a.ben, id)).items[0]).not.toHaveProperty('notInChannel')

    const retry = await t.call(a.ann, 'POST', t.url(id), { clientId: m.clientId, body: m.body })
    expect(sentMessageSchema.parse(await json(retry)).notInChannel).toEqual(m.notInChannel)
    expect((await edit(a.ann, id, m.id, m.body)).notInChannel).toEqual(m.notInChannel)

    const added = createTestEnv()
    expect((await add(a.ann, id, who, added)).status).toBe(200)
    expect(told(added, MESSAGING_MENTIONS_ENTITY)).toEqual([who.id])
    expect(await listed(who, id)).toEqual([[m.body, false, true]])
    expect(await unreadMentions(who, id)).toBe(1)

    const left = createTestEnv()
    await t.call(who, 'POST', t.url(id, 'leave'), undefined, left)
    expect(told(left, MESSAGING_MENTIONS_ENTITY)).toEqual([who.id])
    expect((await t.mentions(who)).items).toEqual([])
  })

  it('R12: joining brings in the threads they were named in, unread', async () => {
    const who = await t.person(a.tenantId)
    const id = await channel('public', [a.ann])
    const root = await t.send(a.ann, id, 'start')
    await t.send(a.ann, id, 'earlier', root.id)
    const reply = await t.send(a.ann, id, at(who), root.id)
    expect(reply.notInChannel.map(p => p.id)).toEqual([who.id])
    expect((await t.threads(who)).items).toEqual([])

    const env = createTestEnv()
    await t.call(who, 'POST', t.url(id, 'join'), undefined, env)
    expect(told(env, MESSAGING_THREADS_ENTITY)).toEqual([who.id])
    const [item] = (await t.threads(who)).items
    expect([item?.root.id, item?.root.thread?.unread]).toEqual([root.id, true])
    expect((await t.mentions(who)).unreadCount).toBe(1)
  })

  it('R12: nobody of another workspace, visiting admin or unknown id is named or reached', async () => {
    const visitor = await t.person(a.tenantId, 'support', true)
    const id = await channel('public', [a.ann])
    const env = createTestEnv()
    const body = `${at(b.ann)} ${at(visitor)} ${personMention(crypto.randomUUID())}`
    const m = await t.send(a.ann, id, body, undefined, env)
    expect([m.mentions, m.notInChannel]).toEqual([[], []])
    expect(
      await db.select().from(messagingMentions).where(eq(messagingMentions.messageId, m.id))
    ).toEqual([])
    expect(toldAnyone(env).filter(to => to === b.ann.id || to === visitor.id)).toEqual([])
    expect((await t.mentions(b.ann)).items).toEqual([])
  })
})

describe('keeping to the people in it', () => {
  it('R3: a private channel’s mentions are hidden from owners outside and the removed', async () => {
    const who = await t.person(a.tenantId)
    const id = await channel('private', [a.ann, who])
    await t.send(a.ann, id, at(who))
    expect((await t.mentions(a.owner)).items.filter(i => i.channel.id === id)).toEqual([])
    await t.leave(id, who)
    expect(await t.mentions(who)).toMatchObject({ items: [], unreadCount: 0 })
    const visitor = await t.person(a.tenantId, null, true)
    expect((await t.call(visitor, 'GET', '/api/messaging/mentions')).status).toBe(403)
    expect((await t.call(b.ann, 'GET', t.url(id))).status).toBe(404)
    expect((await t.post(b.ann, id, at(who))).status).toBe(404)
    expect((await t.call({ ...a.ann, headers: {} }, 'GET', '/api/messaging/mentions')).status).toBe(
      401
    )
  })

  it('R14: deleting a message removes its mentions', async () => {
    const id = await channel('public', [a.ann, a.ben])
    const m = await t.send(a.ann, id, at(a.ben))
    const env = createTestEnv()
    await t.call(a.ann, 'DELETE', t.url(id, `messages/${m.id}`), undefined, env)
    expect(told(env, MESSAGING_MENTIONS_ENTITY)).toEqual([a.ben.id])
    expect(told(env, MESSAGING_CHANNELS_ENTITY)).toEqual([a.ben.id])
    expect(await listed(a.ben, id)).toEqual([])
    expect(await unreadMentions(a.ben, id)).toBe(0)
  })
})
