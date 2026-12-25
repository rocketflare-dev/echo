/** Who is told that someone is writing: the others in the channel, and nobody else. */
import { createTestEnv, setupTestDatabase, stubs } from '@rocketflare/kit-testkit/integration'
import { MESSAGING_TYPING_ENTITY } from '@rocketflare/shared/messaging/index'
import { beforeAll, expect, it, vi } from 'vitest'
import { conversation, ids, type Person, told, toldAnyone } from './conversation'

const db = setupTestDatabase()
const { person, workspace, channel, join, url, call } = conversation(db)

let a: Awaited<ReturnType<typeof workspace>>
let b: Awaited<ReturnType<typeof workspace>>
beforeAll(async () => {
  a = await workspace()
  b = await workspace()
})

const typing = (who: Person, id: string, env = createTestEnv(), body: object = {}) =>
  call(who, 'POST', url(id, 'typing'), body, env)

it.each(['public', 'private', 'dm'] as const)(
  'tells the others in a %s one, and no one else',
  async kind => {
    const id = await channel(a.tenantId, kind, [a.ann, a.ben, a.cat])
    // A visiting platform admin with a row from before is told nothing.
    await join(a.tenantId, id, await person(a.tenantId, 'support', true))
    const env = createTestEnv()
    const rootId = crypto.randomUUID()
    expect((await typing(a.ann, id, env, { rootId })).status).toBe(204)
    await vi.waitFor(() => expect(told(env, MESSAGING_TYPING_ENTITY)).toEqual(ids(a.ben, a.cat)))
    expect(toldAnyone(env)).toEqual(ids(a.ben, a.cat))
    const [{ args } = { args: [] }] = stubs(env).hub.broadcasts
    expect((args.at(-1) as { payload: object }).payload).toEqual({
      entity: MESSAGING_TYPING_ENTITY,
      channelId: id,
      rootId,
      person: { id: a.ann.id, name: a.ann.name },
    })
  }
)

it('refuses anyone who is not in the channel, and tells nobody', async () => {
  const open = await channel(a.tenantId, 'public', [a.ann])
  const closed = await channel(a.tenantId, 'private', [a.ann])
  const env = createTestEnv()
  expect((await typing(a.ben, open, env)).status).toBe(403)
  for (const who of [a.ben, a.owner, a.admin, b.owner])
    expect((await typing(who, closed, env)).status).toBe(404)
  expect((await typing({ ...a.ann, headers: {} }, closed, env)).status).toBe(401)
  expect((await typing(a.ann, closed, env, { rootId: 'x' })).status).toBe(400)
  expect(stubs(env).hub.broadcasts).toEqual([])
})
