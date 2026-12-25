/** Threads over the real app: replying, the thread's page, who sees it unread, and deleting. */
import { createTestEnv, json, setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import { messageSchema } from '@rocketflare/shared/messages/index'
import {
  MESSAGING_CHANNELS_ENTITY,
  MESSAGING_THREADS_ENTITY,
  messagingChangesEntity,
} from '@rocketflare/shared/messaging/index'
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { messagingMentions, messagingReactions } from '@/messaging/db/schema'
import { conversation, ids, type Person, told, toldAnyone } from './conversation'

const db = setupTestDatabase()
const t = conversation(db)

let a: Awaited<ReturnType<typeof t.workspace>>
let b: Awaited<ReturnType<typeof t.workspace>>
beforeAll(async () => {
  a = await t.workspace()
  b = await t.workspace()
})

const channel = (kind: 'public' | 'private', members: Person[]) =>
  t.channel(a.tenantId, kind, members)
const code = async (res: Response) => [res.status, (await json<{ code?: string }>(res)).code]
const readThread = (who: Person, channelId: string, rootId: string, seq: number, env?: never) =>
  t.call(who, 'POST', t.url(channelId, `messages/${rootId}/thread/read`), { seq }, env)
const remove = (who: Person, channelId: string, id: string) =>
  t.call(who, 'DELETE', t.url(channelId, `messages/${id}`))

describe('replying', () => {
  it('the original shows who replied last, from what is not deleted', async () => {
    const id = await channel('public', [a.ann, a.ben])
    const root = await t.send(a.ann, id, 'question')
    await t.send(a.ben, id, 'one', root.id)
    await t.send(a.ann, id, 'two', root.id)
    // Who replied last comes first; a reply since deleted shows nobody.
    const faces = async () =>
      (await t.page(a.ann, id)).items[0]?.thread?.repliers.map(person => person.id)
    expect(await faces()).toEqual([a.ann.id, a.ben.id])
    const third = await t.send(a.ben, id, 'three', root.id)
    expect(await faces()).toEqual([a.ben.id, a.ann.id])
    await remove(a.ben, id, third.id)
    expect(await faces()).toEqual([a.ann.id, a.ben.id])
  })

  it('R1: a reply is in the thread, not the channel, and the original counts it', async () => {
    const id = await channel('public', [a.ann, a.ben])
    const root = await t.send(a.ann, id, 'question')
    expect(root.thread).toBeNull()
    const first = await t.send(a.ben, id, 'one', root.id)
    const second = await t.send(a.ann, id, 'two', root.id)
    expect([first.rootId, first.seq, second.seq]).toEqual([root.id, 1, 2])

    const channelPage = await t.page(a.ann, id)
    expect(channelPage.items.map(m => m.id)).toEqual([root.id])
    expect(channelPage.items[0]?.thread).toMatchObject({ replyCount: 2, lastSeq: 2 })
    const around = await t.page(a.ann, id, '?around=1')
    expect([around.items.map(m => m.id), around.hasOlder, around.hasNewer]).toEqual([
      [root.id],
      false,
      false,
    ])

    const threadPage = await t.thread(a.cat, id, root.id)
    expect(threadPage.root.id).toBe(root.id)
    expect(threadPage.items.map(m => m.body)).toEqual(['one', 'two'])
    expect([threadPage.hasOlder, threadPage.hasNewer]).toEqual([false, false])
    const older = await t.thread(a.cat, id, root.id, '?limit=1&before=2')
    expect([older.items.map(m => m.seq), older.hasOlder, older.hasNewer]).toEqual([
      [1],
      false,
      true,
    ])
  })

  it('R1: what changed carries the reply and its original under one rev', async () => {
    const id = await channel('public', [a.ann])
    const root = await t.send(a.ann, id)
    const reply = await t.send(a.ann, id, 'r', root.id)
    const changed = await t.changes(a.ann, id, root.rev)
    expect(changed.items.map(m => m.id).sort()).toEqual([root.id, reply.id].sort())
    expect(changed.items.map(m => m.rev)).toEqual([reply.rev, reply.rev])
    expect((await t.view(a.ann, id)).lastSeq).toBe(1)
  })

  it('R1: two replies at once get different places, and a retry saves once', async () => {
    const id = await channel('public', [a.ann, a.ben])
    const root = await t.send(a.ann, id)
    const both = await Promise.all([
      t.send(a.ann, id, 'x', root.id),
      t.send(a.ben, id, 'y', root.id),
    ])
    expect(both.map(m => m.seq).sort()).toEqual([1, 2])

    const clientId = crypto.randomUUID()
    const body = { clientId, body: 'once', rootId: root.id }
    const tries = await Promise.all([
      t.call(a.ann, 'POST', t.url(id), body),
      t.call(a.ann, 'POST', t.url(id), body),
    ])
    expect(tries.map(r => r.status).sort()).toEqual([200, 201])
    const [x, y] = await Promise.all(tries.map(r => json<{ id: string }>(r)))
    expect(x?.id).toBe(y?.id)
    expect((await t.page(a.ann, id)).items[0]?.thread).toMatchObject({ replyCount: 3, lastSeq: 3 })
  })

  it('R1: refuses a reply to a reply, to another channel’s message or from outside', async () => {
    const id = await channel('public', [a.ann])
    const other = await channel('public', [a.ann])
    const root = await t.send(a.ann, id)
    const reply = await t.send(a.ann, id, 'r', root.id)
    expect(await code(await t.post(a.ann, id, 'no', reply.id))).toEqual([409, 'not_a_thread'])
    expect((await t.post(a.ann, other, 'no', root.id)).status).toBe(404)
    expect((await t.post(a.ann, id, 'no', crypto.randomUUID())).status).toBe(404)
    expect(await code(await t.post(a.cat, id, 'no', root.id))).toEqual([403, 'not_in_channel'])
    expect((await readThread(a.cat, id, root.id, 1)).status).toBe(403)
    const res = await t.call(a.ann, 'GET', t.url(id, `messages/${reply.id}/thread`))
    expect(await code(res)).toEqual([409, 'not_a_thread'])
  })
})

describe('unread in a thread', () => {
  it('R13: its people see new replies, and the channel stays read for others', async () => {
    const id = await channel('public', [a.ann, a.ben, a.cat])
    const root = await t.send(a.ann, id)
    for (const who of [a.ben, a.cat])
      await t.call(who, 'POST', t.url(id, 'read'), { seq: root.seq })
    const env = createTestEnv()
    const reply = await t.send(a.ben, id, 'r', root.id, env)

    const unread = async (who: Person) => (await t.page(who, id)).items[0]?.thread?.unread
    expect([await unread(a.ann), await unread(a.ben), await unread(a.cat)]).toEqual([
      true,
      false,
      false,
    ])
    expect((await t.view(a.cat, id)).unread).toBe(false)
    expect((await t.view(a.ann, id)).unread).toBe(false)
    expect((await t.threads(a.ann)).items.map(i => i.root.id)).toContain(root.id)
    expect((await t.threads(a.cat)).items.map(i => i.root.id)).not.toContain(root.id)

    expect(told(env, MESSAGING_THREADS_ENTITY)).toEqual(ids(a.ann, a.ben))
    expect(told(env, MESSAGING_CHANNELS_ENTITY)).toEqual([])
    expect(told(env, messagingChangesEntity(id))).toEqual(['everyone'])

    expect((await readThread(a.ann, id, root.id, 99)).status).toBe(204)
    expect(await unread(a.ann)).toBe(false)
    // Reading a thread does not join it, and never goes back.
    expect((await readThread(a.cat, id, root.id, reply.seq)).status).toBe(204)
    expect((await t.threads(a.cat)).items.map(i => i.root.id)).not.toContain(root.id)
    expect((await readThread(a.ann, id, root.id, 0)).status).toBe(204)
    expect(await unread(a.ann)).toBe(false)
  })

  it('R13: someone mentioned in a thread, or in its original, sees it has new replies', async () => {
    const id = await channel('public', [a.ann, a.ben, a.cat, a.admin])
    const root = await t.send(a.ann, id, `for <@${a.admin.id}>`)
    await t.send(a.ann, id, `look <@${a.cat.id}>`, root.id)
    for (const who of [a.admin, a.cat]) {
      const [item] = (await t.threads(who)).items.filter(i => i.root.id === root.id)
      expect(item?.root.thread?.unread).toBe(true)
    }
    expect((await t.threads(a.ben)).items.map(i => i.root.id)).not.toContain(root.id)
  })

  it('R13: lists unread threads first, then by newest reply', async () => {
    const who = await t.person(a.tenantId)
    const id = await channel('public', [who, a.ann])
    const made = []
    for (const body of ['one', 'two', 'three']) {
      const root = await t.send(who, id, body)
      await t.send(a.ann, id, 'r', root.id)
      made.push(root)
    }
    await readThread(who, id, made[2]?.id ?? '', 1)
    const list = await t.threads(who)
    expect(list.items.map(i => i.root.body)).toEqual(['two', 'one', 'three'])
    expect(list.pagination.total).toBe(3)
    expect(list.items[0]?.channel).toMatchObject({ id, kind: 'public', people: [] })
  })
})

describe('deleting', () => {
  it('R14: a deleted original keeps its thread, and takes more replies', async () => {
    const id = await channel('public', [a.ann, a.ben])
    const root = await t.send(a.ann, id, `hi <@${a.ben.id}>`)
    await t.call(a.ben, 'PUT', t.url(id, `messages/${root.id}/reactions`), {
      emoji: '👍',
      on: true,
    })
    await t.send(a.ben, id, 'r', root.id)
    const res = await remove(a.ann, id, root.id)
    expect(messageSchema.parse(await json(res))).toMatchObject({
      body: '',
      deletedAt: expect.any(Date),
      reactions: [],
      mentions: [],
      thread: { replyCount: 1 },
    })
    expect(
      await db.select().from(messagingReactions).where(eq(messagingReactions.messageId, root.id))
    ).toEqual([])
    expect(
      await db.select().from(messagingMentions).where(eq(messagingMentions.messageId, root.id))
    ).toEqual([])
    await t.send(a.ben, id, 'still going', root.id)
    expect((await t.thread(a.ann, id, root.id)).items).toHaveLength(2)
    expect((await t.threads(a.ann)).items.map(i => i.root.id)).toContain(root.id)
  })

  it('R14: a deleted message with no replies takes none', async () => {
    const id = await channel('public', [a.ann])
    const root = await t.send(a.ann, id)
    await remove(a.ann, id, root.id)
    expect(await code(await t.post(a.ann, id, 'r', root.id))).toEqual([409, 'message_deleted'])
  })

  it('R14: deleting a reply lowers the count and never reuses its place', async () => {
    const id = await channel('public', [a.ann])
    const root = await t.send(a.ann, id)
    const reply = await t.send(a.ann, id, 'r', root.id)
    expect((await remove(a.ann, id, reply.id)).status).toBe(200)
    const changed = await t.changes(a.ann, id, reply.rev)
    expect(changed.items.find(m => m.id === root.id)?.thread).toMatchObject({
      replyCount: 0,
      lastSeq: 1,
    })
    expect((await t.send(a.ann, id, 'again', root.id)).seq).toBe(2)
  })
})

describe('who can reach a thread', () => {
  it('R13: a private thread is absent to outsiders, and leaves the lists of those removed', async () => {
    const id = await channel('private', [a.ann, a.ben])
    const env = createTestEnv()
    const root = await t.send(a.ann, id)
    await t.send(a.ben, id, `r <@${a.ann.id}> <@${a.owner.id}>`, root.id, env)
    expect(toldAnyone(env)).toEqual(ids(a.ann, a.ben))

    const visitor = await t.person(a.tenantId, null, true)
    for (const who of [a.owner, a.cat, b.owner]) {
      const res = await t.call(who, 'GET', t.url(id, `messages/${root.id}/thread`))
      expect(res.status).toBe(404)
      expect((await readThread(who, id, root.id, 1)).status).toBe(404)
      expect((await t.post(who, id, 'in', root.id)).status).toBe(404)
      expect((await t.threads(who)).items.map(i => i.root.id)).not.toContain(root.id)
    }
    expect((await t.call(visitor, 'GET', '/api/messaging/threads')).status).toBe(403)
    expect((await t.call(visitor, 'GET', t.url(id, `messages/${root.id}/thread`))).status).toBe(403)

    await t.leave(id, a.ann)
    expect((await t.threads(a.ann)).items.map(i => i.root.id)).not.toContain(root.id)
    expect((await t.call(a.ann, 'GET', t.url(id, `messages/${root.id}/thread`))).status).toBe(404)
  })

  it('R13: another workspace can neither read nor reply to a public thread', async () => {
    const id = await channel('public', [a.ann])
    const root = await t.send(a.ann, id)
    await t.send(a.ann, id, 'r', root.id)
    const res = await t.call(b.owner, 'GET', t.url(id, `messages/${root.id}/thread`))
    expect(res.status).toBe(404)
    expect((await t.post(b.owner, id, 'in', root.id)).status).toBe(404)
    const theirs = await t.channel(b.tenantId, 'public', [b.ann])
    expect((await t.post(b.ann, theirs, 'in', root.id)).status).toBe(404)
    expect((await t.threads(b.ann)).items).toEqual([])
    expect((await t.call({ ...a.ann, headers: {} }, 'GET', '/api/messaging/threads')).status).toBe(
      401
    )
  })
})
