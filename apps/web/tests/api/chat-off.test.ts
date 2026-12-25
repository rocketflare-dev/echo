/** The kit's Chat is off (`src/chat-switch.ts`): no way in, and what was stored is kept. */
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
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

const db = setupTestDatabase()

async function person(tenantId: string, role: 'owner' | 'admin' | 'member', isGlobalAdmin = false) {
  const user = await createTestUser(db, { isGlobalAdmin })
  await linkUserToTenant(db, user.id, tenantId, role)
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, headers }
}

describe('the chat API', () => {
  it('R8: is a 404 for everyone, their own old conversation included, which is kept', async () => {
    const tenantId = (await createTestTenant(db)).id
    const people = [
      await person(tenantId, 'owner'),
      await person(tenantId, 'admin'),
      await person(tenantId, 'member'),
      await person(tenantId, 'member', true),
    ]
    const { conversations } = allTables(db)

    for (const who of people) {
      const [old] = await db
        .insert(conversations)
        .values({
          tenantId,
          userId: who.id,
          title: 'From before',
          provider: 'anthropic',
          model: 'test-model',
        })
        .returning()
      const one = `/api/chat/conversations/${old?.id}`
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
        expect(await json(res)).toMatchObject({ statusCode: 404, error: expect.any(String) })
      }
      const found = await request('/api/global-search?q=From+before', { headers: who.headers })
      expect(found.status).toBe(200)
      expect(await found.text()).not.toContain('/chat/')
    }

    const kept = await db.select().from(conversations).where(eq(conversations.tenantId, tenantId))
    expect(kept).toHaveLength(people.length)
  })
})
