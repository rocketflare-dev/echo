/** Ask Echo's switch, Settings → Domains: off, both chat APIs are gone and what was stored is kept. */
import { allTables } from '@rocketflare/kit-sdk/db'
import {
  createTestSession,
  createTestTenant,
  createTestUser,
  json,
  linkUserToTenant,
  request,
  sessionCookieHeader,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

const db = setupTestDatabase()

async function person(tenantId: string, role: 'owner' | 'admin' | 'member', isGlobalAdmin = false) {
  const user = await createTestUser(db, { isGlobalAdmin })
  await linkUserToTenant(db, user.id, tenantId, role)
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, headers }
}

const turn = (who: { headers: Record<string, string> }, enabled: boolean) =>
  request(
    `/api/domain-grants/${ASK_ECHO_ID}`,
    { method: 'PATCH', headers: who.headers },
    { json: { enabled } }
  )

describe('Ask Echo switched off', () => {
  it('R9: an owner turns it off, both chat APIs are 404 domain_unavailable for everyone, and on again', async () => {
    const tenantId = (await createTestTenant(db)).id
    const elsewhere = (await createTestTenant(db)).id
    const owner = await person(tenantId, 'owner')
    const people = [
      owner,
      await person(tenantId, 'admin'),
      await person(tenantId, 'member'),
      await person(tenantId, 'member', true),
    ]
    const other = await person(elsewhere, 'member')
    const { conversations } = allTables(db)
    const [old] = await db
      .insert(conversations)
      .values({
        tenantId,
        userId: owner.id,
        title: 'From before',
        provider: 'anthropic',
        model: 'test-model',
      })
      .returning()

    const found = async () =>
      (await request('/api/global-search?q=From+before', { headers: owner.headers })).text()
    expect(await found()).toContain(`/chat/${old?.id}`)
    expect((await turn(people[2] ?? owner, false)).status).toBe(403)
    expect((await turn(owner, false)).status).toBe(200)

    const one = `/api/chat/conversations/${old?.id}`
    for (const who of people) {
      for (const [method, path] of [
        ['GET', '/api/chat/conversations'],
        ['POST', '/api/chat/conversations'],
        ['GET', one],
        ['GET', `${one}/stats`],
        ['POST', `${one}/messages`],
        ['POST', `${one}/compact`],
        ['DELETE', one],
        ['POST', '/api/agui/run'],
      ] as const) {
        const res = await request(path, { method, headers: who.headers })
        expect([method, path, res.status]).toEqual([method, path, 404])
        expect(await json(res)).toMatchObject({ code: 'domain_unavailable' })
      }
    }
    expect(await found()).not.toContain('/chat/')
    // Another organisation's is untouched.
    expect((await request('/api/chat/conversations', { headers: other.headers })).status).toBe(200)

    expect((await turn(owner, true)).status).toBe(200)
    expect((await request(one, { headers: owner.headers })).status).toBe(200)
    const kept = await db.select().from(conversations).where(eq(conversations.tenantId, tenantId))
    expect(kept).toHaveLength(1)
  })
})
