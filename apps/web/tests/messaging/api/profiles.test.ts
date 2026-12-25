import { allTables } from '@rocketflare/kit-sdk/db'
import {
  createTestTenant,
  json,
  linkUserToTenant,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { profileSchema } from '@rocketflare/shared/profiles/index'
import { and, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const { workspace, person, call, channel, send, page } = conversation(db)

const profile = (who: Person, id: string) => call(who, 'GET', `/api/messaging/people/${id}`)

async function leaveWorkspace(tenantId: string, who: Person) {
  const { tenantUsers } = allTables(db)
  await db
    .delete(tenantUsers)
    .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, who.id)))
}

let a: Awaited<ReturnType<typeof workspace>>
let b: Awaited<ReturnType<typeof workspace>>
beforeAll(async () => {
  a = await workspace()
  b = await workspace()
})

/** What an id nobody has gives: the whole answer, so that no other refusal can be told from it. */
async function nobody(who: Person) {
  const res = await profile(who, crypto.randomUUID())
  expect(res.status).toBe(404)
  return json(res)
}
async function expectNobody(who: Person, id: string) {
  const res = await profile(who, id)
  expect(res.status).toBe(404)
  expect(await json(res)).toEqual(await nobody(who))
}

describe('profiles', () => {
  it('R2: a profile is a picture, a name, an email and a role, and nothing else', async () => {
    for (const [who, role] of [
      [a.owner, 'owner'],
      [a.admin, 'admin'],
      [a.ben, 'member'],
      // Their own.
      [a.ann, 'member'],
    ] as const) {
      const res = await profile(a.ann, who.id)
      expect(res.status).toBe(200)
      const body = await json<Record<string, unknown>>(res)
      expect(Object.keys(body).sort()).toEqual(['avatarUrl', 'email', 'id', 'name', 'role'])
      expect(profileSchema.parse(body)).toMatchObject({ id: who.id, name: who.name, role })
    }
  })

  it('R5: someone of another workspace is the 404 of an id nobody has, to every role', async () => {
    for (const who of [a.ann, a.admin, a.owner]) {
      await expectNobody(who, b.ben.id)
      await expectNobody(who, b.owner.id)
    }
  })

  it('R5: someone in both workspaces shows the role they have in the one asked from', async () => {
    const both = await person(a.tenantId, 'admin')
    await linkUserToTenant(db, both.id, b.tenantId, 'member')
    const role = async (who: Person) =>
      profileSchema.parse(await json(await profile(who, both.id))).role
    expect(await role(a.ann)).toBe('admin')
    expect(await role(b.ann)).toBe('member')
  })

  it('R5: a visiting platform admin is shown to nobody, and is shown nobody', async () => {
    const visitor = await person(a.tenantId, 'support', true)
    await expectNobody(a.ann, visitor.id)
    await expectNobody(a.owner, visitor.id)
    const passing = await person(a.tenantId, null, true)
    await expectNobody(a.ann, passing.id)
    for (const who of [visitor, passing]) {
      expect((await profile(who, a.ann.id)).status).toBe(403)
      // Refused before anyone is looked for, so an id is never confirmed.
      expect((await profile(who, crypto.randomUUID())).status).toBe(403)
    }
  })

  it('R5: a platform admin who belongs to the workspace has the same limits as anyone in it', async () => {
    const admin = await person(a.tenantId, 'admin', true)
    expect((await profile(a.ann, admin.id)).status).toBe(200)
    await expectNobody(admin, b.ben.id)
  })

  it('R6: someone who has left has no profile, and their messages lead to nobody', async () => {
    const tenantId = (await createTestTenant(db)).id
    const [ann, gone] = [await person(tenantId), await person(tenantId)]
    const channelId = await channel(tenantId, 'public', [ann, gone])
    await send(gone, channelId, 'goodbye')
    expect((await profile(ann, gone.id)).status).toBe(200)
    await leaveWorkspace(tenantId, gone)
    // The interface has no id to open.
    expect((await page(ann, channelId)).items).toMatchObject([{ body: 'goodbye', author: null }])
    await expectNobody(ann, gone.id)
  })
})
