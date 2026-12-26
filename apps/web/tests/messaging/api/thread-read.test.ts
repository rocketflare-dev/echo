/** Reading a thread: the reader's other devices hear of it, nobody else does, and it says how far. */
import { createTestEnv, setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import { MESSAGING_THREADS_ENTITY } from '@rocketflare/shared/messaging/index'
import { expect, it } from 'vitest'
import { conversation, told } from './conversation'

const t = conversation(setupTestDatabase())

it('R1: a thread read on one device is told to that person’s own, once', async () => {
  const a = await t.workspace()
  const id = await t.channel(a.tenantId, 'private', [a.ann, a.ben])
  const root = await t.send(a.ann, id, 'question')
  await t.send(a.ben, id, 'one', root.id)
  await t.send(a.ben, id, 'two', root.id)
  const summary = async (who: typeof a.ann) => (await t.page(who, id)).items[0]?.thread
  expect(await summary(a.ann)).toMatchObject({ unread: true, lastReadSeq: 0 })

  const read = async (who: typeof a.ann, seq: number) => {
    const env = createTestEnv()
    const url = t.url(id, `messages/${root.id}/thread/read`)
    const res = await t.call(who, 'POST', url, { seq }, env)
    return [res.status, told(env, MESSAGING_THREADS_ENTITY)]
  }
  expect(await read(a.ann, 1)).toEqual([204, [a.ann.id]])
  expect(await summary(a.ann)).toMatchObject({ unread: true, lastReadSeq: 1 })
  expect(await read(a.ann, 2)).toEqual([204, [a.ann.id]])
  expect(await summary(a.ann)).toMatchObject({ unread: false, lastReadSeq: 2 })
  // Nothing moved, so there is nothing to say.
  expect(await read(a.ann, 2)).toEqual([204, []])
})

it('R1: another workspace cannot read a thread or have its reading told', async () => {
  const [a, b] = [await t.workspace(), await t.workspace()]
  const id = await t.channel(a.tenantId, 'public', [a.ann, a.ben])
  const root = await t.send(a.ann, id, 'question')
  await t.send(a.ben, id, 'one', root.id)
  const env = createTestEnv()
  const url = t.url(id, `messages/${root.id}/thread/read`)
  expect((await t.call(b.ann, 'POST', url, { seq: 1 }, env)).status).toBe(404)
  expect(told(env, MESSAGING_THREADS_ENTITY)).toEqual([])
  expect((await t.page(a.ann, id)).items[0]?.thread?.unread).toBe(true)
})
