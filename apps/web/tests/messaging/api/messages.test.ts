/**
 * Messages over the real app: sending once however often it is retried, pages and changes, who may
 * edit and delete, unread, live nudges, and nothing crossing a channel's or a workspace's edge.
 */

import {
  createTestEnv,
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
  MESSAGE_CHANGES_MAX,
  type Message,
  type MessageChanges,
  type MessagePage,
  messageChangesSchema,
  messagePageSchema,
  messageSchema,
} from '@rocketflare/shared/messages/index'
import {
  MESSAGING_CHANNELS_ENTITY,
  messagingChangesEntity,
} from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  messagingChannelMembers,
  messagingChannels,
  messagingMessages,
} from '../../../src/messaging/db/schema'

const db = setupTestDatabase()

type Role = 'owner' | 'admin' | 'member'
interface Person {
  id: string
  headers: Record<string, string>
}

async function person(tenantId: string, role: Role | null, isGlobalAdmin = false) {
  const user = await createTestUser(db, { isGlobalAdmin })
  if (role) await linkUserToTenant(db, user.id, tenantId, role)
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, headers }
}

async function workspace() {
  const tenantId = (await createTestTenant(db)).id
  return {
    tenantId,
    owner: await person(tenantId, 'owner'),
    admin: await person(tenantId, 'admin'),
    ann: await person(tenantId, 'member'),
    ben: await person(tenantId, 'member'),
    cat: await person(tenantId, 'member'),
    /** A platform admin who is an ordinary member of this workspace. */
    platform: await person(tenantId, 'member', true),
  }
}

let a: Awaited<ReturnType<typeof workspace>>
let b: Awaited<ReturnType<typeof workspace>>
beforeAll(async () => {
  a = await workspace()
  b = await workspace()
})

async function channel(kind: 'public' | 'private' | 'dm', members: Person[]) {
  const [row] = await db
    .insert(messagingChannels)
    .values({
      tenantId: a.tenantId,
      kind,
      name: kind === 'dm' ? null : `c-${crypto.randomUUID()}`,
      dmKey: kind === 'dm' ? crypto.randomUUID() : null,
    })
    .returning()
  const id = row?.id ?? ''
  for (const m of members) await join(id, m)
  return id
}

const join = (channelId: string, m: Person) =>
  db.insert(messagingChannelMembers).values({ tenantId: a.tenantId, channelId, userId: m.id })

const memberOf = (channelId: string, m: Person) =>
  and(eq(messagingChannelMembers.channelId, channelId), eq(messagingChannelMembers.userId, m.id))

const leave = (channelId: string, m: Person) =>
  db.delete(messagingChannelMembers).where(memberOf(channelId, m))

async function counters(channelId: string) {
  const [row] = await db
    .select({ seq: messagingChannels.lastSeq, rev: messagingChannels.lastRev })
    .from(messagingChannels)
    .where(eq(messagingChannels.id, channelId))
  return row
}

async function lastRead(channelId: string, m: Person) {
  const [row] = await db
    .select({ seq: messagingChannelMembers.lastReadSeq })
    .from(messagingChannelMembers)
    .where(memberOf(channelId, m))
  return row?.seq
}

const url = (channelId: string, rest = 'messages') => `/api/messaging/channels/${channelId}/${rest}`

function call(who: Person, method: string, path: string, body?: unknown, env = createTestEnv()) {
  return request(path, { method, headers: who.headers }, { env, json: body })
}

const send = (
  who: Person,
  channelId: string,
  body = 'hello',
  clientId: string = crypto.randomUUID(),
  env = createTestEnv()
) => call(who, 'POST', url(channelId), { clientId, body }, env)

async function sent(who: Person, channelId: string, body = 'hello'): Promise<Message> {
  const res = await send(who, channelId, body)
  expect(res.status).toBe(201)
  return messageSchema.parse(await res.json())
}

const edit = (who: Person, m: Message, body = 'changed') =>
  call(who, 'PATCH', url(m.channelId, `messages/${m.id}`), { body })
const remove = (who: Person, m: Message) =>
  call(who, 'DELETE', url(m.channelId, `messages/${m.id}`))

async function page(who: Person, channelId: string, query = ''): Promise<MessagePage> {
  const res = await call(who, 'GET', `${url(channelId)}${query}`)
  expect(res.status).toBe(200)
  return messagePageSchema.parse(await res.json())
}

async function changes(who: Person, channelId: string, since: number): Promise<MessageChanges> {
  const res = await call(who, 'GET', url(channelId, `changes?since=${since}`))
  expect(res.status).toBe(200)
  return messageChangesSchema.parse(await res.json())
}

/** Who was told what: `everyone` for a workspace-wide nudge. */
function nudges(env: ReturnType<typeof createTestEnv>) {
  return stubs(env).hub.broadcasts.map(call => {
    const event = call.args.at(-1) as { payload: { entity: string } }
    const to = call.args.length > 2 ? [call.args[1]].flat() : ['everyone']
    return { to: to as string[], entity: event.payload.entity }
  })
}

const told = (env: ReturnType<typeof createTestEnv>, entity: string) =>
  [
    ...new Set(
      nudges(env)
        .filter(n => n.entity === entity)
        .flatMap(n => n.to)
    ),
  ].sort()

/** Every route of a channel, as one person tries it. */
async function everyRoute(who: Person, m: Message) {
  const id = m.channelId
  const results = [
    await call(who, 'GET', url(id)),
    await call(who, 'GET', url(id, 'changes?since=0')),
    await send(who, id),
    await edit(who, m),
    await remove(who, m),
    await call(who, 'POST', url(id, 'read'), { seq: 1 }),
  ]
  return Promise.all(results.map(async r => ({ status: r.status, body: await json(r) })))
}

const absent = {
  status: 404,
  body: { error: 'Channel not found', statusCode: 404, code: 'not_found' },
}

describe('sending', () => {
  it('saves a message with the next place and marks it read for its author', async () => {
    const id = await channel('public', [a.ann, a.ben])
    const first = await sent(a.ann, id, 'one')
    const second = await sent(a.ben, id, 'two')
    expect([first.seq, second.seq]).toEqual([1, 2])
    expect(second.rev).toBe(2)
    expect(first.author?.id).toBe(a.ann.id)
    expect(await lastRead(id, a.ann)).toBe(1)
    expect(await lastRead(id, a.ben)).toBe(2)
  })

  it('R11: a retry with the same clientId never posts twice', async () => {
    const id = await channel('public', [a.ann])
    const clientId = crypto.randomUUID()
    const first = await send(a.ann, id, 'once', clientId)
    const retry = await send(a.ann, id, 'once', clientId)
    expect([first.status, retry.status]).toEqual([201, 200])
    expect(await json<Message>(retry)).toEqual(await json<Message>(first))
    expect(await counters(id)).toEqual({ seq: 1, rev: 1 })
    expect((await page(a.ann, id)).items).toHaveLength(1)
  })

  it('R11: two retries at the same moment save one message and use one place', async () => {
    const id = await channel('public', [a.ann])
    const clientId = crypto.randomUUID()
    const both = await Promise.all([
      send(a.ann, id, 'once', clientId),
      send(a.ann, id, 'once', clientId),
    ])
    expect(both.map(r => r.status).sort()).toEqual([200, 201])
    const [x, y] = await Promise.all(both.map(r => json<Message>(r)))
    expect(x?.id).toBe(y?.id)
    expect(await counters(id)).toEqual({ seq: 1, rev: 1 })
  })

  it('gives messages sent at once their own places', async () => {
    const id = await channel('public', [a.ann, a.ben])
    await Promise.all([sent(a.ann, id), sent(a.ben, id), sent(a.ann, id), sent(a.ben, id)])
    expect((await page(a.ann, id)).items.map(m => m.seq)).toEqual([1, 2, 3, 4])
  })

  it('does not let in a message from someone removed while sending it', async () => {
    const id = await channel('private', [a.ann, a.ben])
    let sending: Promise<Response> | undefined
    await db.transaction(async tx => {
      await tx.select().from(messagingChannels).where(eq(messagingChannels.id, id)).for('update')
      sending = send(a.ann, id)
      // Long enough to pass the first check and wait on the channel's row.
      await new Promise(resolve => setTimeout(resolve, 500))
      await tx.delete(messagingChannelMembers).where(memberOf(id, a.ann))
    })
    expect((await sending)?.status).toBe(404)
    expect(await counters(id)).toEqual({ seq: 0, rev: 0 })
    expect((await page(a.ben, id)).items).toEqual([])
  })

  it('refuses an empty message with the error envelope', async () => {
    const id = await channel('public', [a.ann])
    const res = await send(a.ann, id, '   ')
    expect(res.status).toBe(400)
    expect(await json(res)).toMatchObject({ statusCode: 400 })
  })

  it('refuses a request without a session', async () => {
    const id = await channel('public', [])
    expect((await request(url(id))).status).toBe(401)
    expect((await request(url(id, 'changes?since=0'))).status).toBe(401)
  })
})

describe('pages and changes', () => {
  async function filled(count: number) {
    const id = await channel('public', [a.ann])
    await db.insert(messagingMessages).values(
      Array.from({ length: count }, (_, i) => ({
        tenantId: a.tenantId,
        channelId: id,
        authorUserId: a.ann.id,
        clientId: crypto.randomUUID(),
        seq: i + 1,
        rev: i + 1,
        body: `m${i + 1}`,
      }))
    )
    await db
      .update(messagingChannels)
      .set({ lastSeq: count, lastRev: count })
      .where(eq(messagingChannels.id, id))
    return id
  }

  it('cuts pages by place: newest, before, after and around', async () => {
    const id = await filled(10)
    const cut = async (query: string) => {
      const p = await page(a.ann, id, query)
      return [p.items.map(m => m.seq), p.hasOlder, p.hasNewer, p.rev]
    }
    expect(await cut('?limit=3')).toEqual([[8, 9, 10], true, false, 10])
    expect(await cut('?limit=3&before=8')).toEqual([[5, 6, 7], true, true, 10])
    expect(await cut('?limit=3&before=4')).toEqual([[1, 2, 3], false, true, 10])
    expect(await cut('?limit=3&after=0')).toEqual([[1, 2, 3], false, true, 10])
    expect(await cut('?limit=3&after=7')).toEqual([[8, 9, 10], true, false, 10])
    expect(await cut('?limit=4&around=5')).toEqual([[3, 4, 5, 6], true, true, 10])
    expect(await cut('?limit=4&around=1')).toEqual([[1, 2], false, true, 10])
    expect((await call(a.ann, 'GET', `${url(id)}?before=2&after=1`)).status).toBe(400)
  })

  it('answers what changed since a rev, edits and deletions in rev order', async () => {
    const id = await channel('public', [a.ann])
    const one = await sent(a.ann, id, 'one')
    const two = await sent(a.ann, id, 'two')
    expect((await edit(a.ann, one, 'one!')).status).toBe(200)
    expect((await remove(a.ann, two)).status).toBe(200)
    const after = await changes(a.ann, id, 2)
    expect(after.items.map(m => [m.id, m.rev, m.body])).toEqual([
      [one.id, 3, 'one!'],
      [two.id, 4, ''],
    ])
    expect(after).toMatchObject({ rev: 4, reset: false })
    expect((await changes(a.ann, id, 4)).items).toEqual([])
  })

  it('says reset, with no items, when too much changed', async () => {
    const id = await filled(MESSAGE_CHANGES_MAX + 1)
    expect(await changes(a.ann, id, 0)).toEqual({
      items: [],
      rev: MESSAGE_CHANGES_MAX + 1,
      reset: true,
    })
    const all = await changes(a.ann, id, 1)
    expect([all.items.length, all.reset]).toEqual([MESSAGE_CHANGES_MAX, false])
  })
})

describe('live updates', () => {
  it('R4: a send nudges the other person’s open tabs, and asking for changes returns it', async () => {
    const id = await channel('public', [a.ann, a.ben])
    const before = await page(a.ben, id)
    const env = createTestEnv()
    const res = await send(a.ann, id, 'live', crypto.randomUUID(), env)
    const message = await json<Message>(res)
    expect(told(env, messagingChangesEntity(id))).toEqual(['everyone'])
    expect(told(env, MESSAGING_CHANNELS_ENTITY)).toEqual([a.ann.id, a.ben.id].sort())
    expect((await changes(a.ben, id, before.rev)).items.map(m => m.id)).toEqual([message.id])
  })

  it('R4: a private channel’s nudges reach its members and nobody else', async () => {
    const id = await channel('private', [a.ann, a.ben])
    const env = createTestEnv()
    expect((await send(a.ann, id, 'quiet', crypto.randomUUID(), env)).status).toBe(201)
    const members = [a.ann.id, a.ben.id].sort()
    expect(told(env, messagingChangesEntity(id))).toEqual(members)
    expect(told(env, MESSAGING_CHANNELS_ENTITY)).toEqual(members)
    expect(
      nudges(env)
        .flatMap(n => n.to)
        .filter(to => !members.includes(to))
    ).toEqual([])
  })
})

describe('unread', () => {
  it('R6: a new message leaves the channel unread until it is marked read', async () => {
    const id = await channel('public', [a.ann, a.ben])
    await sent(a.ann, id)
    await sent(a.ann, id)
    expect([(await counters(id))?.seq, await lastRead(id, a.ben)]).toEqual([2, 0])

    const env = createTestEnv()
    const res = await call(a.ben, 'POST', url(id, 'read'), { seq: 99 }, env)
    expect(res.status).toBe(204)
    expect(await lastRead(id, a.ben)).toBe(2)
    expect(told(env, MESSAGING_CHANNELS_ENTITY)).toEqual([a.ben.id])

    // Never backwards, and no nudge when nothing moved.
    const again = createTestEnv()
    expect((await call(a.ben, 'POST', url(id, 'read'), { seq: 1 }, again)).status).toBe(204)
    expect(await lastRead(id, a.ben)).toBe(2)
    expect(nudges(again)).toEqual([])
  })
})

describe('editing and deleting', () => {
  it('R7: the author edits their own, marked, and nobody else can', async () => {
    const id = await channel('public', [a.ann, a.ben])
    const m = await sent(a.ann, id, 'typo')
    expect((await edit(a.ben, m)).status).toBe(403)
    const res = await edit(a.ann, m, 'fixed')
    expect(res.status).toBe(200)
    expect(messageSchema.parse(await res.json())).toMatchObject({
      body: 'fixed',
      rev: 2,
      seq: 1,
      editedAt: expect.any(Date),
    })
  })

  it('R7: deleting leaves no text, and a deleted message cannot be edited', async () => {
    const id = await channel('dm', [a.ann, a.ben])
    const m = await sent(a.ann, id, 'secret words')
    expect((await remove(a.ben, m)).status).toBe(403)
    const res = await remove(a.ann, m)
    expect(await json<Message>(res)).toMatchObject({ body: '', deletedAt: expect.any(String) })
    const [row] = await db.select().from(messagingMessages).where(eq(messagingMessages.id, m.id))
    expect(row?.body).toBe('')
    expect((await edit(a.ann, m)).status).toBe(409)
    expect((await remove(a.ann, m)).status).toBe(200)
    expect(await counters(id)).toEqual({ seq: 1, rev: 2 })
  })

  it('R7: an author who is no longer in the channel can neither edit nor delete', async () => {
    const open = await channel('public', [a.ann])
    const closed = await channel('private', [a.ann])
    const inOpen = await sent(a.ann, open)
    const inClosed = await sent(a.ann, closed)
    await leave(open, a.ann)
    await leave(closed, a.ann)
    expect((await edit(a.ann, inOpen)).status).toBe(403)
    expect((await remove(a.ann, inOpen)).status).toBe(403)
    expect((await edit(a.ann, inClosed)).status).toBe(404)
    expect((await remove(a.ann, inClosed)).status).toBe(404)
  })

  it('R9: an owner or admin deletes anyone’s in a public channel without joining, never edits', async () => {
    const id = await channel('public', [a.ann])
    for (const boss of [a.owner, a.admin]) {
      const m = await sent(a.ann, id)
      expect((await edit(boss, m)).status).toBe(403)
      expect((await remove(boss, m)).status).toBe(200)
    }
    await join(id, a.owner)
    const m = await sent(a.ann, id)
    expect((await edit(a.owner, m)).status).toBe(403)
    expect((await remove(a.cat, m)).status).toBe(403)
  })

  it('R9: an owner or admin in a private channel deletes only their own', async () => {
    const id = await channel('private', [a.ann, a.owner, a.admin])
    const m = await sent(a.ann, id)
    expect((await remove(a.owner, m)).status).toBe(403)
    expect((await remove(a.admin, m)).status).toBe(403)
  })

  it('R9: a platform admin has only their workspace membership’s say', async () => {
    const id = await channel('public', [a.ann])
    const m = await sent(a.ann, id)
    expect((await remove(a.platform, m)).status).toBe(403)

    // Visiting, with no membership here: the session opens their own workspace, or none.
    const visitor = await person(b.tenantId, 'owner', true)
    const elsewhere = {
      id: visitor.id,
      headers: sessionCookieHeader(await createTestSession(db, visitor.id, a.tenantId)),
    }
    for (const answer of await everyRoute(elsewhere, m)) expect(answer).toEqual(absent)
    for (const answer of await everyRoute(await person(a.tenantId, null, true), m)) {
      expect(answer).toMatchObject({ status: 403, body: { code: 'no_tenant' } })
    }
    expect(await counters(id)).toEqual({ seq: 1, rev: 1 })
  })
})

describe('who may read and post', () => {
  it('R8: a member reads a public channel without joining, and must join to post', async () => {
    const id = await channel('public', [a.ann])
    const m = await sent(a.ann, id, 'open')
    expect((await page(a.cat, id)).items.map(i => i.id)).toEqual([m.id])
    expect((await changes(a.cat, id, 0)).items).toHaveLength(1)
    const res = await send(a.cat, id)
    expect(res.status).toBe(403)
    expect(await json(res)).toMatchObject({ statusCode: 403, code: 'not_in_channel' })
    await join(id, a.cat)
    expect((await send(a.cat, id)).status).toBe(201)
  })

  it('answers everyone outside a private channel or direct message as if it were absent', async () => {
    for (const kind of ['private', 'dm'] as const) {
      const id = await channel(kind, [a.ann, a.ben])
      const m = await sent(a.ann, id)
      for (const who of [a.cat, a.owner, a.admin, a.platform]) {
        for (const answer of await everyRoute(who, m)) expect(answer).toEqual(absent)
      }
      expect(await counters(id)).toEqual({ seq: 1, rev: 1 })
    }
  })

  it('R5: someone in another workspace gets nothing, even with a direct link', async () => {
    const id = await channel('public', [a.ann])
    const m = await sent(a.ann, id)
    for (const who of [b.owner, b.ann, b.platform]) {
      for (const answer of await everyRoute(who, m)) expect(answer).toEqual(absent)
    }
    expect((await page(a.ann, id)).items.map(i => i.body)).toEqual(['hello'])
  })

  it('does not reach a message through another channel’s address', async () => {
    const id = await channel('private', [a.ann])
    const other = await channel('public', [a.cat])
    const m = await sent(a.ann, id)
    const moved = { ...m, channelId: other }
    expect((await remove(a.cat, moved)).status).toBe(404)
    expect((await remove(a.owner, moved)).status).toBe(404)
  })
})
