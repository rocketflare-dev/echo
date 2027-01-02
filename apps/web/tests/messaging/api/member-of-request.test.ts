/**
 * The reads that take the caller's membership from the request's own session (`requireMemberOfRequest`) and ask
 * nothing more: they refuse whom the database's own check refuses, from the next request on.
 */
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createTestSession,
  json,
  sessionCookieHeader,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const { person, workspace, call } = conversation(db)

const READS = [
  'blocks',
  'emoji',
  'presence',
  'mentions',
  'mentions/unread',
  'agreement',
  'home',
  'chat-facts',
]

describe.each(READS)('GET /api/messaging/%s', path => {
  const read = (who: Person) => call(who, 'GET', `/api/messaging/${path}`)
  const setRole = (tenantId: string, who: Person, role: 'member' | 'support') =>
    db
      .update(tenantUsers)
      .set({ role })
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, who.id)))

  it('answers a member, and not one who has been removed', async () => {
    const { tenantId, ann } = await workspace()
    expect((await read(ann)).status).toBe(200)
    await db
      .delete(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, ann.id)))
    expect((await read(ann)).status).toBe(403)
  })

  it('refuses a visiting platform admin, whatever let them in', async () => {
    const { tenantId } = await workspace()
    const visitor = await person(tenantId, 'support', true)
    const res = await read(visitor)
    expect(res.status).toBe(403)
    expect(await json(res)).toMatchObject({ code: 'not_a_member' })
    expect((await read(await person(tenantId, null, true))).status).toBe(403)
    // The role is this request's, not the one the session began with.
    await setRole(tenantId, visitor, 'member')
    expect((await read(visitor)).status).toBe(200)
    await setRole(tenantId, visitor, 'support')
    expect((await read(visitor)).status).toBe(403)
  })

  it('never answers about a workspace the caller is not in', async () => {
    const [a, b] = [await workspace(), await workspace()]
    const headers = sessionCookieHeader(await createTestSession(db, a.ann.id, b.tenantId))
    await db.delete(tenantUsers).where(eq(tenantUsers.userId, a.ann.id))
    expect((await read({ ...a.ann, headers })).status).toBe(403)
  })
})
