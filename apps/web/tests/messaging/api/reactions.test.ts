/** Reactions over the real app: adding and removing, who reacted, the limit and who may. */
import { createTestEnv, json, setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import { messageSchema } from '@rocketflare/shared/messages/index'
import {
  MESSAGING_CHANNELS_ENTITY,
  messagingChangesEntity,
} from '@rocketflare/shared/messaging/index'
import { reactionPeopleResponseSchema } from '@rocketflare/shared/reactions/index'
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { messagingReactions } from '@/messaging/db/schema'
import { conversation, ids, type Person, told, toldAnyone } from './conversation'

const db = setupTestDatabase()
const t = conversation(db)

let a: Awaited<ReturnType<typeof t.workspace>>
let b: Awaited<ReturnType<typeof t.workspace>>
beforeAll(async () => {
  a = await t.workspace()
  b = await t.workspace()
})

const path = (channelId: string, messageId: string) =>
  t.url(channelId, `messages/${messageId}/reactions`)
const set = (
  who: Person,
  m: { channelId: string; id: string },
  emoji: string,
  on = true,
  env?: ReturnType<typeof createTestEnv>
) => t.call(who, 'PUT', path(m.channelId, m.id), { emoji, on }, env)
const reacted = async (
  who: Person,
  m: { channelId: string; id: string },
  emoji: string,
  on = true
) => {
  const res = await set(who, m, emoji, on)
  expect(res.status).toBe(200)
  return messageSchema.parse(await json(res))
}
const code = async (res: Response) => [res.status, (await json<{ code?: string }>(res)).code]

describe('reacting', () => {
  it('R2: adds and removes a reaction, and says who reacted', async () => {
    const id = await t.channel(a.tenantId, 'public', [a.ann, a.ben])
    const m = await t.send(a.ann, id)
    await reacted(a.ben, m, '🎉')
    await reacted(a.ann, m, '👍')
    const both = await reacted(a.ann, m, '🎉')
    expect(both.reactions).toEqual([
      { emoji: '🎉', count: 2, mine: true, names: [a.ben.name, a.ann.name] },
      { emoji: '👍', count: 1, mine: true, names: [a.ann.name] },
    ])
    expect((await t.page(a.cat, id)).items[0]?.reactions.map(r => r.mine)).toEqual([false, false])
    expect([both.seq, (await t.view(a.ben, id)).lastSeq]).toEqual([1, 1])

    const res = await t.call(a.cat, 'GET', path(id, m.id))
    const people = reactionPeopleResponseSchema.parse(await json(res))
    expect(people.items.map(i => [i.emoji, i.people.map(p => p.id)])).toEqual([
      ['🎉', [a.ben.id, a.ann.id]],
      ['👍', [a.ann.id]],
    ])

    const less = await reacted(a.ann, m, '🎉', false)
    expect(less.reactions.find(r => r.emoji === '🎉')).toMatchObject({ count: 1, mine: false })
  })

  it('R2: setting what is already so changes nothing and tells nobody', async () => {
    const id = await t.channel(a.tenantId, 'public', [a.ann])
    const m = await t.send(a.ann, id)
    const once = await reacted(a.ann, m, '👍')
    for (const [emoji, on] of [
      ['👍', true],
      ['🎉', false],
    ] as const) {
      const env = createTestEnv()
      const res = await set(a.ann, m, emoji, on, env)
      expect(messageSchema.parse(await json(res)).rev).toBe(once.rev)
      expect(toldAnyone(env)).toEqual([])
    }
  })

  it('R2: sends ten names at most, and counts everyone', async () => {
    const people: Person[] = []
    for (let i = 0; i < 12; i++) people.push(await t.person(a.tenantId))
    const id = await t.channel(a.tenantId, 'public', people)
    const m = await t.send(people[0] as Person, id)
    for (const who of people) await reacted(who, m, '👍')
    const [reaction] = (await t.page(a.ann, id)).items[0]?.reactions ?? []
    expect([reaction?.count, reaction?.names.length]).toEqual([12, 10])
  })

  it('R2: stops at twenty different emoji, and compares them as sent', async () => {
    const id = await t.channel(a.tenantId, 'public', [a.ann, a.ben])
    const m = await t.send(a.ann, id)
    const emoji = [...'😀😁😂😃😄😅😆😇😈😉😊😋😌😍😎😏😐😑😒👍']
    expect(emoji).toHaveLength(20)
    for (const one of emoji) await reacted(a.ann, m, one)
    expect(await code(await set(a.ann, m, '👍🏽'))).toEqual([409, 'too_many_reactions'])
    expect((await reacted(a.ben, m, '👍')).reactions).toHaveLength(20)
    expect((await set(a.ann, m, 'ok')).status).toBe(400)
  })

  it('R2: nudges a private channel’s members only, and not the channel list', async () => {
    const id = await t.channel(a.tenantId, 'private', [a.ann, a.ben])
    const m = await t.send(a.ann, id)
    const env = createTestEnv()
    expect((await set(a.ben, m, '👍', true, env)).status).toBe(200)
    expect(told(env, messagingChangesEntity(id))).toEqual(ids(a.ann, a.ben))
    expect(told(env, MESSAGING_CHANNELS_ENTITY)).toEqual([])
    expect(toldAnyone(env)).toEqual(ids(a.ann, a.ben))
    expect((await t.changes(a.ann, id, m.rev)).items[0]?.reactions).toHaveLength(1)
  })

  it('R2: needs membership to react, and only reading to see', async () => {
    const open = await t.channel(a.tenantId, 'public', [a.ann])
    const m = await t.send(a.ann, open)
    expect(await code(await set(a.cat, m, '👍'))).toEqual([403, 'not_in_channel'])
    expect((await t.call(a.cat, 'GET', path(open, m.id))).status).toBe(200)

    const closed = await t.channel(a.tenantId, 'private', [a.ann])
    const secret = await t.send(a.ann, closed)
    await reacted(a.ann, secret, '👍')
    const visitor = await t.person(a.tenantId, 'support', true)
    for (const who of [a.owner, a.cat, b.owner]) {
      expect((await set(who, secret, '👍')).status).toBe(404)
      expect((await t.call(who, 'GET', path(closed, secret.id))).status).toBe(404)
    }
    expect((await set(visitor, secret, '👍')).status).toBeGreaterThanOrEqual(403)
    expect((await t.call(visitor, 'GET', path(open, m.id))).status).toBe(404)
    expect((await set(b.owner, m, '👍')).status).toBe(404)
    expect((await t.call(b.owner, 'GET', path(open, m.id))).status).toBe(404)
    expect((await t.call({ ...a.ann, headers: {} }, 'GET', path(open, m.id))).status).toBe(401)
    // Nor through another channel's address.
    expect((await set(a.ann, { channelId: open, id: secret.id }, '🎉')).status).toBe(404)
  })

  it('R14: deleting a message removes its reactions, and it takes no more', async () => {
    const id = await t.channel(a.tenantId, 'public', [a.ann])
    const m = await t.send(a.ann, id)
    await reacted(a.ann, m, '👍')
    await t.call(a.ann, 'DELETE', t.url(id, `messages/${m.id}`))
    expect(
      await db.select().from(messagingReactions).where(eq(messagingReactions.messageId, m.id))
    ).toEqual([])
    expect(await code(await set(a.ann, m, '👍'))).toEqual([409, 'message_deleted'])
  })
})
