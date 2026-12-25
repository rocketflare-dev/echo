/**
 * Channels and direct messages over the real app: who may see, join, add, remove and leave, one
 * direct message per set of people, and nothing crossing a workspace or reaching someone outside.
 * Posting is the messages half's test.
 */

import { allTables } from '@rocketflare/kit-sdk/db'
import {
  createTestEnv,
  createTestGlobalAdmin,
  createTestSession,
  createTestTenant,
  createTestUser,
  json,
  linkUserToTenant,
  request,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import {
  browseChannelsResponseSchema,
  channelListResponseSchema,
  channelMembersResponseSchema,
  channelSchema,
  peopleResponseSchema,
} from '@rocketflare/shared/channels/index'
import { and, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { messagingChannelMembers, messagingChannels } from '@/messaging/db/schema'

const db = setupTestDatabase()
const BASE = '/api/messaging'

type Role = 'owner' | 'admin' | 'support' | 'member'

async function person(tenantId: string, role: Role = 'member') {
  const user = await createTestUser(db)
  await linkUserToTenant(db, user.id, tenantId, role)
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, email: user.email, headers }
}
type Person = Awaited<ReturnType<typeof person>>

async function workspace() {
  const tenantId = (await createTestTenant(db)).id
  return {
    tenantId,
    owner: await person(tenantId, 'owner'),
    admin: await person(tenantId, 'admin'),
    ann: await person(tenantId),
    ben: await person(tenantId),
    cat: await person(tenantId),
  }
}

/** A platform admin: in the workspace at `role`, or only visiting it. */
async function platformAdmin(tenantId: string, role?: Role) {
  const user = await createTestGlobalAdmin(db)
  if (role) await linkUserToTenant(db, user.id, tenantId, role)
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, email: user.email, headers }
}

const get = (who: Person, path: string) => request(`${BASE}${path}`, { headers: who.headers })
const post = (who: Person, path: string, body?: unknown, env = createTestEnv()) =>
  request(`${BASE}${path}`, { method: 'POST', headers: who.headers }, { json: body, env })
const del = (who: Person, path: string, env = createTestEnv()) =>
  request(`${BASE}${path}`, { method: 'DELETE', headers: who.headers }, { env })

let serial = 0
const unique = (stem: string) => `${stem}-${Date.now().toString(36)}-${++serial}`

async function create(who: Person, kind: 'public' | 'private', userIds: string[] = []) {
  const res = await post(who, '/channels', { kind, name: unique(kind), userIds })
  expect(res.status).toBe(201)
  return channelSchema.parse(await json(res))
}

async function dm(who: Person, userIds: string[]) {
  const res = await post(who, '/direct-messages', { userIds })
  return { status: res.status, channel: channelSchema.parse(await json(res)) }
}

const mine = async (who: Person) =>
  channelListResponseSchema.parse(await json(await get(who, '/channels'))).items

const browse = async (who: Person, q = '') =>
  browseChannelsResponseSchema.parse(
    await json(await get(who, `/channels/browse?pageSize=200&q=${encodeURIComponent(q)}`))
  )

const memberIds = async (who: Person, id: string) =>
  channelMembersResponseSchema
    .parse(await json(await get(who, `/channels/${id}/members`)))
    .items.map(p => p.id)

const code = async (res: Response) => (await json<{ code?: string }>(res)).code

/** Every way to a channel by id answers as if it were not there. */
async function expectNoChannel(who: Person, id: string) {
  for (const res of [
    await get(who, `/channels/${id}`),
    await get(who, `/channels/${id}/members`),
    await post(who, `/channels/${id}/join`),
    await post(who, `/channels/${id}/leave`),
    await post(who, `/channels/${id}/members`, { userIds: [who.id] }),
    await del(who, `/channels/${id}/members/${crypto.randomUUID()}`),
  ])
    expect(res.status).toBe(404)
}

/** A platform admin with no membership here is turned away before any channel is looked for. */
async function expectShutOut(who: Person, id: string) {
  for (const res of [
    await get(who, `/channels/${id}`),
    await get(who, `/channels/${id}/members`),
    await get(who, '/channels'),
    await get(who, '/channels/browse'),
    await get(who, '/people'),
    await post(who, `/channels/${id}/join`),
    await post(who, '/channels', { kind: 'public', name: unique('v') }),
    await post(who, '/direct-messages', { userIds: [a.ann.id] }),
  ]) {
    expect(res.status).toBe(403)
    expect(await code(res)).toBe('no_tenant')
  }
}

let a: Awaited<ReturnType<typeof workspace>>
let b: Awaited<ReturnType<typeof workspace>>
beforeAll(async () => {
  a = await workspace()
  b = await workspace()
})

describe('public channels', () => {
  it('R1: a member creates a public channel and another finds it and joins it', async () => {
    const name = unique('Team News')
    const made = await post(a.ann, '/channels', { kind: 'public', name })
    expect(made.status).toBe(201)
    const channel = channelSchema.parse(await json(made))
    expect(channel.name).toBe(name.toLowerCase().replace(/\s+/g, '-'))
    expect(channel).toMatchObject({ isMember: true, canRemoveMembers: false, unread: false })

    const found = (await browse(a.ben, channel.name ?? '')).items
    expect(found).toEqual([{ id: channel.id, name: channel.name, memberCount: 1, isMember: false }])
    const joined = await post(a.ben, `/channels/${channel.id}/join`)
    expect(joined.status).toBe(200)
    expect(channelSchema.parse(await json(joined)).isMember).toBe(true)
    expect((await post(a.ben, `/channels/${channel.id}/join`)).status).toBe(200)
    expect((await mine(a.ben)).map(c => c.id)).toContain(channel.id)
    expect((await browse(a.ben, channel.name ?? '')).items[0]).toMatchObject({
      memberCount: 2,
      isMember: true,
    })
  })

  it('R8: a member reads a public channel without joining, and may not act in it', async () => {
    const channel = await create(a.ann, 'public')
    const read = await get(a.ben, `/channels/${channel.id}`)
    expect(read.status).toBe(200)
    expect(channelSchema.parse(await json(read))).toMatchObject({
      isMember: false,
      lastReadSeq: 0,
      unread: false,
    })
    expect(await memberIds(a.ben, channel.id)).toEqual([a.ann.id])
    const added = await post(a.ben, `/channels/${channel.id}/members`, { userIds: [a.cat.id] })
    expect(added.status).toBe(403)
    expect(await code(added)).toBe('not_in_channel')
    expect((await mine(a.ben)).map(c => c.id)).not.toContain(channel.id)
  })

  it('treats what was said before someone joined or was added as read', async () => {
    const channel = await create(a.ann, 'public')
    await db
      .update(messagingChannels)
      .set({ lastSeq: 7 })
      .where(eq(messagingChannels.id, channel.id))
    const joined = channelSchema.parse(
      await json(await post(a.ben, `/channels/${channel.id}/join`))
    )
    expect(joined).toMatchObject({ lastSeq: 7, lastReadSeq: 7, unread: false })
    await post(a.ann, `/channels/${channel.id}/members`, { userIds: [a.cat.id] })
    expect((await mine(a.cat)).find(c => c.id === channel.id)).toMatchObject({
      lastReadSeq: 7,
      unread: false,
    })
    expect((await mine(a.ann)).find(c => c.id === channel.id)?.unread).toBe(true)
  })

  it('refuses a public name that is taken', async () => {
    const channel = await create(a.ann, 'public')
    const res = await post(a.ben, '/channels', { kind: 'public', name: channel.name })
    expect(res.status).toBe(409)
    expect(await code(res)).toBe('channel_name_taken')
  })

  it('refuses a request with no session', async () => {
    expect((await request(`${BASE}/channels`)).status).toBe(401)
  })
})

describe('private channels', () => {
  it('R2: someone not added, admins included, finds it nowhere and cannot open its link', async () => {
    const channel = await create(a.ann, 'private', [a.ben.id])
    expect((await mine(a.ben)).map(c => c.id)).toContain(channel.id)
    expect((await get(a.ben, `/channels/${channel.id}`)).status).toBe(200)

    const outsiders = [
      a.cat,
      a.owner,
      a.admin,
      await platformAdmin(a.tenantId, 'admin'),
      // How a platform admin visits a workspace.
      await platformAdmin(a.tenantId, 'support'),
    ]
    for (const who of outsiders) {
      await expectNoChannel(who, channel.id)
      for (const path of ['/channels', '/channels/browse?pageSize=200']) {
        const body = await (await get(who, path)).text()
        expect(body).not.toContain(channel.id)
        expect(body).not.toContain(channel.name)
      }
    }
    await expectShutOut(await platformAdmin(a.tenantId), channel.id)
    expect(await memberIds(a.ann, channel.id)).toHaveLength(2)
  })

  it('R2: a visiting platform admin reads no public channel either, and nobody can add them', async () => {
    const channel = await create(a.ann, 'public')
    const visitor = await platformAdmin(a.tenantId, 'support')
    await expectNoChannel(visitor, channel.id)
    expect((await get(visitor, `/channels/${channel.id}/messages`)).status).toBe(404)
    for (const res of [
      await get(visitor, '/channels'),
      await get(visitor, '/channels/browse'),
      await get(visitor, '/people'),
      await post(visitor, '/channels', { kind: 'public', name: unique('v') }),
      await post(visitor, '/direct-messages', { userIds: [a.ann.id] }),
    ])
      expect(res.status).toBe(403)

    const people = peopleResponseSchema.parse(await json(await get(a.ann, '/people'))).items
    expect(people.map(p => p.id)).not.toContain(visitor.id)
    const added = await post(a.ann, `/channels/${channel.id}/members`, { userIds: [visitor.id] })
    expect(await code(added)).toBe('unknown_person')
    // Not even one who was in the channel before their membership became a visit.
    await db.insert(messagingChannelMembers).values({
      tenantId: a.tenantId,
      channelId: channel.id,
      userId: visitor.id,
    })
    await expectNoChannel(visitor, channel.id)
  })

  it('R2: a taken-name error never gives a private name away', async () => {
    const channel = await create(a.ann, 'private')
    const name = channel.name
    expect((await post(a.cat, '/channels', { kind: 'public', name })).status).toBe(201)
    expect((await post(a.owner, '/channels', { kind: 'private', name })).status).toBe(201)
  })

  it('R2: a member adds people, who then see it', async () => {
    const channel = await create(a.ann, 'private', [a.ben.id])
    const res = await post(a.ben, `/channels/${channel.id}/members`, {
      userIds: [a.cat.id, a.cat.id, a.ann.id],
    })
    expect(res.status).toBe(200)
    const { items } = channelMembersResponseSchema.parse(await json(res))
    expect(items.map(p => p.id).sort()).toEqual([a.ann.id, a.ben.id, a.cat.id].sort())
    expect(items.filter(p => p.isCreator).map(p => p.id)).toEqual([a.ann.id])
    expect((await get(a.cat, `/channels/${channel.id}`)).status).toBe(200)
  })

  it('R2: a platform admin not in the workspace is refused public channels too', async () => {
    const channel = await create(a.ann, 'public')
    await expectShutOut(await platformAdmin(a.tenantId), channel.id)
  })
})

describe('leaving and removing', () => {
  it('R10: anyone leaves a channel, and a private one is then gone for them', async () => {
    const open = await create(a.ann, 'public', [a.ben.id])
    expect((await post(a.ben, `/channels/${open.id}/leave`)).status).toBe(204)
    expect((await mine(a.ben)).map(c => c.id)).not.toContain(open.id)
    expect((await post(a.ben, `/channels/${open.id}/leave`)).status).toBe(403)

    const closed = await create(a.ann, 'private', [a.ben.id])
    expect((await post(a.ann, `/channels/${closed.id}/leave`)).status).toBe(204)
    await expectNoChannel(a.ann, closed.id)
    expect((await get(a.ben, `/channels/${closed.id}`)).status).toBe(200)
  })

  it('R10: only the creator removes people from a private channel, and access ends at once', async () => {
    const channel = await create(a.ann, 'private', [a.ben.id, a.cat.id])
    expect(channel.canRemoveMembers).toBe(true)
    const path = `/channels/${channel.id}/members`
    expect((await del(a.ben, `${path}/${a.cat.id}`)).status).toBe(403)
    // The creator leaves this way only, however their id is spelt.
    expect((await del(a.ann, `${path}/${a.ann.id.toUpperCase()}`)).status).toBe(400)

    const env = createTestEnv()
    expect((await del(a.ann, `${path}/${a.cat.id}`, env)).status).toBe(204)
    await expectNoChannel(a.cat, channel.id)
    expect((await mine(a.cat)).map(c => c.id)).not.toContain(channel.id)
    // The person removed is told too, so their tab closes it.
    expect(JSON.stringify(stubs(env).hub.broadcasts)).toContain(a.cat.id)
    expect((await del(a.ann, `${path}/${a.cat.id}`)).status).toBe(404)
  })

  it('R14: once the creator leaves, the longest-standing member removes people', async () => {
    const channel = await create(a.ann, 'private')
    const members = `/channels/${channel.id}/members`
    for (const who of [a.cat, a.ben, a.owner]) await post(a.ann, members, { userIds: [who.id] })
    const may = async (who: Person) => {
      const one = channelSchema.parse(await json(await get(who, `/channels/${channel.id}`)))
      const listed = (await mine(who)).find(c => c.id === channel.id)
      expect(listed?.canRemoveMembers).toBe(one.canRemoveMembers)
      return one.canRemoveMembers
    }
    expect([await may(a.ann), await may(a.cat)]).toEqual([true, false])
    expect((await del(a.cat, `${members}/${a.owner.id}`)).status).toBe(403)

    await post(a.ann, `/channels/${channel.id}/leave`)
    expect([await may(a.cat), await may(a.ben), await may(a.owner)]).toEqual([true, false, false])
    expect((await del(a.owner, `${members}/${a.ben.id}`)).status).toBe(403)
    expect((await del(a.cat, `${members}/${a.owner.id}`)).status).toBe(204)
    await expectNoChannel(a.owner, channel.id)

    // The creator, added back, has the right again.
    await post(a.ben, members, { userIds: [a.ann.id] })
    expect([await may(a.ann), await may(a.cat)]).toEqual([true, false])
  })

  it('R10: nobody is removed from a public channel', async () => {
    const channel = await create(a.ann, 'public', [a.ben.id])
    expect((await del(a.ann, `/channels/${channel.id}/members/${a.ben.id}`)).status).toBe(403)
  })
})

describe('direct messages', () => {
  it('R3: a member starts one with one or more people, and each set has one', async () => {
    const first = await dm(a.ann, [a.ben.id, a.cat.id])
    expect(first.status).toBe(201)
    expect(first.channel).toMatchObject({ kind: 'dm', name: null, isMember: true })
    expect(first.channel.people.map(p => p.id).sort()).toEqual([a.ben.id, a.cat.id].sort())

    const again = await dm(a.cat, [a.ann.id.toUpperCase(), a.ben.id, a.cat.id])
    expect(again.status).toBe(200)
    expect(again.channel.id).toBe(first.channel.id)
    const listed = (await mine(a.ben)).find(c => c.id === first.channel.id)
    expect(listed?.people.map(p => p.id).sort()).toEqual([a.ann.id, a.cat.id].sort())

    const pair = await dm(a.ann, [a.ben.id])
    expect(pair.channel.id).not.toBe(first.channel.id)
    await expectNoChannel(a.owner, pair.channel.id)
  })

  it('R3: two requests at once get the same conversation', async () => {
    const w = await workspace()
    const [x, y] = await Promise.all([dm(w.ann, [w.ben.id]), dm(w.ben, [w.ann.id])])
    expect(x.channel.id).toBe(y.channel.id)
    expect([x.status, y.status].sort()).toEqual([200, 201])
    expect(await memberIds(w.ann, x.channel.id)).toHaveLength(2)
  })

  it('R3: someone who left the workspace and came back is put back in', async () => {
    const w = await workspace()
    const { channel } = await dm(w.ann, [w.ben.id])
    const { tenantUsers } = allTables(db)
    await db
      .delete(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, w.ben.id)))
    await linkUserToTenant(db, w.ben.id, w.tenantId, 'member')
    await db
      .update(messagingChannels)
      .set({ lastSeq: 3 })
      .where(eq(messagingChannels.id, channel.id))
    const again = await dm(w.ann, [w.ben.id])
    expect(again.channel.id).toBe(channel.id)
    const rows = await db
      .select()
      .from(messagingChannelMembers)
      .where(eq(messagingChannelMembers.channelId, channel.id))
    expect(rows.find(r => r.userId === w.ben.id)?.lastReadSeq).toBe(3)
  })

  it('keeps its people fixed, and needs somebody else', async () => {
    const { channel } = await dm(a.ann, [a.ben.id])
    const path = `/channels/${channel.id}`
    for (const res of [
      await post(a.ann, `${path}/members`, { userIds: [a.cat.id] }),
      await post(a.ann, `${path}/leave`),
      await del(a.ann, `${path}/members/${a.ben.id}`),
    ]) {
      expect(res.status).toBe(403)
      expect(await code(res)).toBe('direct_message_fixed')
    }
    expect((await post(a.ann, '/direct-messages', { userIds: [a.ann.id] })).status).toBe(400)
  })
})

describe('another workspace', () => {
  it('R5: sees no channel, person or message of the first, even with a direct link', async () => {
    const open = await create(a.ann, 'public')
    const closed = await create(a.ann, 'private', [a.ben.id])
    const direct = (await dm(a.ann, [a.ben.id])).channel
    for (const who of [b.owner, b.ann]) {
      for (const channel of [open, closed, direct]) await expectNoChannel(who, channel.id)
      expect((await mine(who)).map(c => c.id)).not.toContain(open.id)
      expect((await browse(who, open.name ?? '')).items).toEqual([])
      const people = peopleResponseSchema.parse(await json(await get(who, '/people'))).items
      expect(people.map(p => p.id)).not.toContain(a.ann.id)
    }
    // A name taken there is free here.
    expect((await post(b.ann, '/channels', { kind: 'public', name: open.name })).status).toBe(201)
  })

  it('R5: cannot have its people added to a channel or a direct message', async () => {
    const channel = await create(a.ann, 'public')
    for (const res of [
      await post(a.ann, `/channels/${channel.id}/members`, { userIds: [b.ann.id] }),
      await post(a.ann, '/direct-messages', { userIds: [a.ben.id, b.ann.id] }),
      await post(a.ann, '/channels', { kind: 'private', name: 'x', userIds: [b.ann.id] }),
    ]) {
      expect(res.status).toBe(400)
      expect(await code(res)).toBe('unknown_person')
    }
  })
})

describe('people', () => {
  it('lists the others in the workspace, matched by email', async () => {
    const res = await get(a.ann, `/people?q=${encodeURIComponent(a.ben.email)}`)
    expect(peopleResponseSchema.parse(await json(res)).items.map(p => p.id)).toEqual([a.ben.id])
    const all = peopleResponseSchema.parse(await json(await get(a.ann, '/people'))).items
    expect(all.map(p => p.id)).not.toContain(a.ann.id)
  })
})

describe('live updates', () => {
  const sentTo = (env: ReturnType<typeof createTestEnv>) =>
    JSON.stringify(stubs(env).hub.broadcasts)

  it('tells the whole workspace of a new public channel, and only its people of a private one', async () => {
    const open = createTestEnv()
    await post(a.ann, '/channels', { kind: 'public', name: unique('live') }, open)
    expect(stubs(open).hub.broadcasts.some(x => x.args[0] === 'broadcast')).toBe(true)

    const closed = createTestEnv()
    await post(a.ann, '/channels', { kind: 'private', name: unique('live') }, closed)
    expect(stubs(closed).hub.broadcasts.some(x => x.args[0] === 'broadcast')).toBe(false)
    expect(sentTo(closed)).toContain(a.ann.id)
    expect(sentTo(closed)).not.toContain(a.cat.id)
  })

  it('tells the person who left', async () => {
    const channel = await create(a.ann, 'private', [a.ben.id])
    const env = createTestEnv()
    await post(a.ben, `/channels/${channel.id}/leave`, undefined, env)
    expect(sentTo(env)).toContain(a.ben.id)
  })
})
