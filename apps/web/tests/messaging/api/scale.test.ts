/**
 * What keeps Echo quick with hundreds of people online (docs/app/performance/): a new message tells its
 * people one number and no more, and a send asks little of the database while others wait for it.
 */
import { tenants } from '@rocketflare/kit-sdk/schema-symbols'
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
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import type { SentMessage } from '@rocketflare/shared/messages/index'
import {
  INDEX_THREAD_JOB,
  MESSAGING_CHANGED_ENTITY,
  MESSAGING_CHANNELS_ENTITY,
  messagingChangesEntity,
  PUSHED_BODY_MAX,
} from '@rocketflare/shared/messaging/index'
import { and, eq, isNull } from 'drizzle-orm'
import { PostgresJsPreparedQuery } from 'drizzle-orm/postgres-js/session'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  messagingChannelMembers,
  messagingChannels,
  messagingMentions,
  messagingMessages,
} from '../../../src/messaging/db/schema'

const db = setupTestDatabase()
const API = '/api/messaging'

interface Person {
  id: string
  headers: Record<string, string>
}
let tenantId = ''
let ann: Person
let ben: Person
let admin: Person

async function person(tenant: string, role: 'admin' | 'member'): Promise<Person> {
  const { id } = await createTestUser(db)
  await linkUserToTenant(db, id, tenant, role)
  return { id, headers: sessionCookieHeader(await createTestSession(db, id, tenant)) }
}

beforeAll(async () => {
  tenantId = (await createTestTenant(db)).id
  ann = await person(tenantId, 'member')
  ben = await person(tenantId, 'member')
  admin = await person(tenantId, 'admin')
})
afterEach(() => vi.restoreAllMocks())

async function channel(kind: 'public' | 'private', members: Person[]): Promise<string> {
  const [row] = await db
    .insert(messagingChannels)
    .values({ tenantId, kind, name: `c-${crypto.randomUUID()}` })
    .returning()
  const channelId = row?.id ?? ''
  await db
    .insert(messagingChannelMembers)
    .values(members.map(m => ({ tenantId, channelId, userId: m.id })))
  return channelId
}

const call = (who: Person, method: string, path: string, body?: unknown, env = createTestEnv()) =>
  request(`${API}${path}`, { method, headers: who.headers }, { env, json: body })

const send = (who: Person, id: string, body: object = {}, env = createTestEnv()) =>
  call(
    who,
    'POST',
    `/channels/${id}/messages`,
    { clientId: crypto.randomUUID(), body: 'secret words', ...body },
    env
  )

/** The text of every statement from here on. */
function watchStatements(): string[] {
  const texts: string[] = []
  const prepared = PostgresJsPreparedQuery.prototype
  const { execute } = prepared
  vi.spyOn(prepared, 'execute').mockImplementation(function (this: typeof prepared, values) {
    texts.push((this as unknown as { queryString: string }).queryString)
    return execute.call(this, values)
  })
  return texts
}

/** Every nudge of the channel lists: who it went to, and all it said. */
const listNudges = (env: ReturnType<typeof createTestEnv>) =>
  stubs(env)
    .hub.broadcasts.map(({ args }) => ({
      to: args.length > 2 ? [args[1]].flat().map(String).sort() : 'everyone',
      payload: (args.at(-1) as { payload: { entity: string } }).payload,
    }))
    .filter(n => n.payload.entity === MESSAGING_CHANNELS_ENTITY)

describe('what a new message says', () => {
  it.each(['private', 'dm'] as const)(
    'sends a message in a %s conversation to the people in it, and nobody else a word',
    async kind => {
      const id =
        kind === 'dm'
          ? (
              await json<{ id: string }>(
                await call(ann, 'POST', '/direct-messages', { userIds: [ben.id] })
              )
            ).id
          : await channel(kind, [ann, ben])
      const env = createTestEnv()
      const { notInChannel: _, ...message } = await json<SentMessage>(await send(ann, id, {}, env))
      const people = [ann.id, ben.id].sort()
      expect(JSON.parse(JSON.stringify(listNudges(env)))).toEqual([
        {
          to: people,
          payload: {
            entity: MESSAGING_CHANNELS_ENTITY,
            arrived: { channelId: id, seq: 1, authorId: ann.id, message },
          },
        },
      ])
      // By name, every one: a workspace-wide nudge would tell others that it exists.
      for (const { args } of stubs(env).hub.broadcasts) {
        expect(args).toHaveLength(3)
        expect([args[1]].flat().map(String).sort()).toEqual(people)
      }
      // As the other person reads it.
      const read = await json<{ items: object[] }>(
        await call(ben, 'GET', `/channels/${id}/messages`)
      )
      expect(read.items).toEqual([message])
    }
  )

  it('sends a private message to nobody who was taken out before it, and tells them to drop the channel', async () => {
    const id = await channel('private', [ann, ben])
    await db
      .update(messagingChannels)
      .set({ createdByUserId: ann.id })
      .where(eq(messagingChannels.id, id))
    const out = createTestEnv()
    expect(
      (await call(ann, 'DELETE', `/channels/${id}/members/${ben.id}`, undefined, out)).status
    ).toBe(204)
    expect(listNudges(out).filter(n => n.to.includes(ben.id))).toEqual([
      {
        to: [ben.id],
        payload: { entity: MESSAGING_CHANNELS_ENTITY, removed: { channelId: id } },
      },
    ])
    const after = createTestEnv()
    expect((await send(ann, id, {}, after)).status).toBe(201)
    expect(JSON.stringify(stubs(after).hub.broadcasts)).toContain('secret words')
    expect(JSON.stringify(stubs(after).hub.broadcasts)).not.toContain(ben.id)
  })

  it('tells nobody to drop a public channel they left: they may still read it', async () => {
    const id = await channel('public', [ann, ben])
    const env = createTestEnv()
    expect((await call(ben, 'POST', `/channels/${id}/leave`, undefined, env)).status).toBe(204)
    expect(JSON.stringify(stubs(env).hub.broadcasts)).not.toContain('removed')
  })

  it('sends a public channel’s message to its members, and to the rest only its number', async () => {
    const id = await channel('public', [ann, ben])
    const env = createTestEnv()
    const saved = await json<SentMessage>(
      await send(ann, id, { body: `secret words <@${admin.id}>` }, env)
    )
    const { notInChannel, ...message } = saved
    expect(notInChannel.map(p => p.id)).toEqual([admin.id])
    const all = stubs(env).hub.broadcasts.map(({ args }) => args)
    const withText = all.filter(args => JSON.stringify(args.at(-1)).includes('secret words'))
    expect(withText).toHaveLength(1)
    expect([withText[0]?.[1]].flat().map(String).sort()).toEqual([ann.id, ben.id].sort())
    expect(JSON.parse(JSON.stringify(withText[0]?.at(-1))).payload.arrived.message).toEqual(message)
    // Everyone else in the workspace: that something has this `rev`, after the message itself.
    expect(all.at(-1)?.at(-1)).toMatchObject({
      payload: { entity: messagingChangesEntity(id), rev: message.rev },
    })
    expect(all.at(-1)).toHaveLength(2)
  })

  it('has a long message, a reply and an edit that is too long asked for', async () => {
    const id = await channel('public', [ann, ben])
    const env = createTestEnv()
    const root = await json<SentMessage>(
      await send(ann, id, { body: 'x'.repeat(PUSHED_BODY_MAX + 1) }, env)
    )
    await send(ann, id, { rootId: root.id }, env)
    const long = 'secret words'.padEnd(PUSHED_BODY_MAX + 1, '.')
    await call(ann, 'PATCH', `/channels/${id}/messages/${root.id}`, { body: long }, env)
    const said = stubs(env).hub.broadcasts.map(({ args }) => JSON.stringify(args))
    expect(said.filter(s => /xxxx|secret words|"rev"/.test(s))).toEqual([])
    expect(said.filter(s => s.includes(messagingChangesEntity(id)))).toHaveLength(3)
  })

  it.each(['public', 'private'] as const)(
    'sends an edit and a reaction in a %s channel to its colleagues, with nothing that is one reader’s own',
    async kind => {
      const id = await channel(kind, [ann, ben])
      const guest = await createTestUser(db)
      await linkUserToTenant(db, guest.id, tenantId, GUEST_ROLE as 'member')
      await db.insert(messagingChannelMembers).values({ tenantId, channelId: id, userId: guest.id })
      const { id: messageId } = await json<SentMessage>(await send(ann, id))
      const colleagues = [ann.id, ben.id].sort()
      const said = (env: ReturnType<typeof createTestEnv>) =>
        stubs(env).hub.broadcasts.map(({ args }) => ({
          to: args.length > 2 ? [args[1]].flat().map(String).sort() : 'everyone',
          payload: JSON.parse(JSON.stringify(args.at(-1))).payload,
        }))
      const path = `/channels/${id}/messages/${messageId}`
      const rest = kind === 'public' ? 'everyone' : colleagues

      const edit = createTestEnv()
      const edited = await json<SentMessage>(
        await call(ann, 'PATCH', path, { body: 'other words' }, edit)
      )
      expect(edited.rev).toBe(2)
      expect(said(edit)).toEqual([
        {
          to: colleagues,
          payload: {
            entity: MESSAGING_CHANGED_ENTITY,
            channelId: id,
            messageId,
            rev: 2,
            change: { edit: { body: 'other words', editedAt: edited.editedAt, mentions: [] } },
          },
        },
        // A guest is given no number, so asks.
        { to: [guest.id], payload: { entity: messagingChangesEntity(id) } },
        { to: rest, payload: { entity: messagingChangesEntity(id), rev: 2 } },
      ])

      const reaction = createTestEnv()
      expect(
        (await call(ben, 'PUT', `${path}/reactions`, { emoji: '👍', on: true }, reaction)).status
      ).toBe(200)
      const [first, ...after] = said(reaction)
      expect(first?.to).toEqual(colleagues)
      expect(first?.payload.change).toEqual({
        reacted: {
          by: ben.id,
          emoji: '👍',
          on: true,
          all: [{ emoji: '👍', count: 1, names: [expect.any(String)] }],
        },
      })
      expect(after.map(one => one.to)).toEqual([[guest.id], rest])
    }
  )

  it('leaves the lists alone for a reply, and has them read again for a mention', async () => {
    const id = await channel('public', [ann, ben])
    const root = await json<SentMessage>(await send(ann, id))
    const replied = createTestEnv()
    await send(ann, id, { rootId: root.id }, replied)
    expect(listNudges(replied)).toEqual([])
    const named = createTestEnv()
    await send(ann, id, { body: `<@${ben.id}> look` }, named)
    expect(listNudges(named)).toContainEqual({
      to: [ben.id],
      payload: { entity: MESSAGING_CHANNELS_ENTITY },
    })
  })

  it('moves how far a person has read in one statement: forward, never past the newest, and only for those in it', async () => {
    const id = await channel('public', [ann, ben])
    for (let i = 0; i < 3; i++) await send(ann, id, { body: `<@${ben.id}> ${i}` })
    const place = async () => {
      const [row] = await db
        .select({ seq: messagingChannelMembers.lastReadSeq })
        .from(messagingChannelMembers)
        .where(
          and(eq(messagingChannelMembers.channelId, id), eq(messagingChannelMembers.userId, ben.id))
        )
      const unread = await db.$count(
        messagingMentions,
        and(
          eq(messagingMentions.channelId, id),
          eq(messagingMentions.userId, ben.id),
          isNull(messagingMentions.readAt)
        )
      )
      return { seq: row?.seq, unread }
    }
    const read = async (who: Person, seq: number) =>
      (await call(who, 'POST', `/channels/${id}/read`, { seq })).status

    const texts = watchStatements()
    expect(await read(ben, 2)).toBe(204)
    expect(texts.filter(text => text.includes('messaging_'))).toHaveLength(1)
    expect(await place()).toEqual({ seq: 2, unread: 1 })
    expect(await read(ben, 1)).toBe(204)
    expect(await place()).toEqual({ seq: 2, unread: 1 })
    expect(await read(ben, 99)).toBe(204)
    expect(await place()).toEqual({ seq: 3, unread: 0 })

    expect(await read(admin, 3)).toBe(403)
    const hidden = await channel('private', [ann])
    expect((await call(ben, 'POST', `/channels/${hidden}/read`, { seq: 1 })).status).toBe(404)
    const stranger = await person((await createTestTenant(db)).id, 'member')
    expect(await read(stranger, 3)).toBe(404)
  })

  it('says how far a person has read to their own tabs alone', async () => {
    const id = await channel('public', [ann, ben])
    await send(ann, id)
    const env = createTestEnv()
    await call(ben, 'POST', `/channels/${id}/read`, { seq: 1 }, env)
    expect(listNudges(env)).toEqual([
      {
        to: [ben.id],
        payload: { entity: MESSAGING_CHANNELS_ENTITY, read: { channelId: id, seq: 1 } },
      },
    ])
  })
})

describe('a send', () => {
  it('gives its numbers back when refused or repeated, so places have no gaps', async () => {
    const id = await channel('public', [ann, ben])
    const clientId = crypto.randomUUID()
    const answers = await Promise.all([
      send(ann, id, { clientId }),
      send(ann, id, { clientId }),
      send(ann, id, { clientId }),
      send(ben, id),
      send(admin, id),
      send(ben, id, { rootId: crypto.randomUUID() }),
      send(ben, id),
    ])
    expect(answers.map(r => r.status).sort()).toEqual([200, 200, 201, 201, 201, 403, 404])
    const saved = await db
      .select({ seq: messagingMessages.seq, rev: messagingMessages.rev })
      .from(messagingMessages)
      .where(eq(messagingMessages.channelId, id))
      .orderBy(messagingMessages.seq)
    expect(saved).toEqual([1, 2, 3].map(n => ({ seq: n, rev: n })))
    const [counters] = await db
      .select({ seq: messagingChannels.lastSeq, rev: messagingChannels.lastRev })
      .from(messagingChannels)
      .where(eq(messagingChannels.id, id))
    expect(counters).toEqual({ seq: 3, rev: 3 })
  })

  it('answers a repeated reply with the first, even once its thread takes no more', async () => {
    const id = await channel('public', [ann])
    const root = await json<SentMessage>(await send(ann, id))
    const clientId = crypto.randomUUID()
    const first = await json<SentMessage>(await send(ann, id, { rootId: root.id, clientId }))
    await db
      .update(messagingMessages)
      .set({ body: '', deletedAt: new Date(), lastReplySeq: 0 })
      .where(eq(messagingMessages.id, root.id))
    const again = await send(ann, id, { rootId: root.id, clientId })
    expect(again.status).toBe(200)
    expect((await json<SentMessage>(again)).id).toBe(first.id)
    expect((await send(ann, id, { rootId: root.id })).status).toBe(409)
  })

  it('holds the channel for two statements', async () => {
    const id = await channel('public', [ann, ben])
    const texts = watchStatements()
    expect((await send(ann, id)).status).toBe(201)
    const locked = texts.findIndex(text => text.includes('update messaging_channels'))
    const inserted = texts.findIndex(text => /insert into "messaging_messages"/.test(text))
    expect(locked).toBeGreaterThan(-1)
    expect(inserted).toBe(locked + 1)
    // Nothing after it writes: the rest is the answer and who to tell.
    expect(
      texts.slice(inserted + 1).filter(text => /^\s*(insert|update|delete)/i.test(text))
    ).toEqual([])
    expect(texts.length).toBeLessThanOrEqual(9)
  })

  it('waits before indexing its thread, so a burst is indexed once', async () => {
    const id = await channel('public', [ann])
    const env = createTestEnv()
    await send(ann, id, {}, env)
    const job = stubs(env).queue.messages.find(
      m => (m.body as { type: string }).type === INDEX_THREAD_JOB
    )
    expect(job?.options).toEqual({ delaySeconds: 30 })
  })
})

describe('the Mentions badge', () => {
  const unread = async (who: Person) => {
    const res = await call(who, 'GET', '/mentions/unread')
    return { status: res.status, body: await json(res) }
  }

  it('counts the caller’s own unread mentions in channels they are in, and no others', async () => {
    const person1 = await person(tenantId, 'member')
    const inside = await channel('private', [ann, person1])
    const outside = await channel('private', [ann])
    await send(ann, inside, { body: `<@${person1.id}> one` })
    await send(ann, inside, { body: `<@${person1.id}> two` })
    await send(ann, outside, { body: `<@${person1.id}> not for you yet` })
    expect(await unread(person1)).toEqual({ status: 200, body: { unreadCount: 2 } })
    await call(person1, 'POST', `/channels/${inside}/read`, { seq: 1 })
    expect(await unread(person1)).toEqual({ status: 200, body: { unreadCount: 1 } })
    expect(await unread(ann)).toEqual({ status: 200, body: { unreadCount: 0 } })
  })

  it('counts nothing of another workspace, and asks for a session', async () => {
    const other = (await createTestTenant(db)).id
    const visitor = await person(other, 'member')
    const id = await channel('public', [ann, ben])
    const [message] = await db
      .select({ id: messagingMessages.id })
      .from(messagingMessages)
      .where(eq(messagingMessages.id, (await json<SentMessage>(await send(ann, id))).id))
    // The same person, in both workspaces, mentioned in the first.
    await linkUserToTenant(db, visitor.id, tenantId, 'member')
    await db.insert(messagingChannelMembers).values({ tenantId, channelId: id, userId: visitor.id })
    await db.insert(messagingMentions).values({
      tenantId,
      channelId: id,
      messageId: message?.id ?? '',
      userId: visitor.id,
      seq: 1,
      viaChannel: false,
    })
    expect(await unread(visitor)).toEqual({ status: 200, body: { unreadCount: 0 } })
    expect((await request(`${API}/mentions/unread`)).status).toBe(401)
    expect(await db.$count(tenants, eq(tenants.id, other))).toBe(1)
  })
})
