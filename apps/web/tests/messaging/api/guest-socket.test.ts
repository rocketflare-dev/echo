/**
 * A guest's live connection (docs/app/guests.md), over `GET /ws` and the real hub: they are let in, and
 * hear what is sent to them by name and nothing sent to the whole workspace.
 */
import { type FakeWebSocket, HostedHubNamespace } from '@rocketflare/kit-testkit/fixtures/bindings'
import {
  createTestEnv,
  createTestSession,
  createTestTenant,
  createTestUser,
  linkUserToTenant,
  request,
  sessionCookieHeader,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { describe, expect, it } from 'vitest'

const db = setupTestDatabase()
const hubs = new HostedHubNamespace()
const env = createTestEnv({ NOTIFICATIONS_HUB: hubs as never })

/** The workspace's hub, called as the Worker calls it. */
const hubOf = (tenantId: string) =>
  hubs.get(hubs.idFromName(tenantId)) as unknown as {
    broadcast(e: unknown): Promise<unknown>
    broadcastToUser(userId: string, e: unknown): Promise<unknown>
    broadcastToUsers(userIds: string[], e: unknown): Promise<unknown>
  }

async function connect(tenantId: string, role: string, extra: Record<string, string> = {}) {
  const user = await createTestUser(db)
  await linkUserToTenant(db, user.id, tenantId, role as 'member')
  const cookie = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  const res = await request(
    `/ws?tenantId=${tenantId}`,
    { headers: { ...cookie, ...extra, Upgrade: 'websocket', Connection: 'Upgrade' } },
    { env }
  )
  const socket = (res as unknown as { webSocket: FakeWebSocket | null }).webSocket
  return { userId: user.id, status: res.status, frames: () => socket?.frames ?? [], socket, cookie }
}

const event = (tenantId: string, id: string) =>
  ({
    type: 'member.changed',
    tenantId,
    at: new Date().toISOString(),
    payload: { id },
  }) as never

describe('a guest’s socket', () => {
  it('R4 hears what is sent to them by name, and nothing sent to the whole workspace', async () => {
    const tenantId = (await createTestTenant(db)).id
    // A header of the client's own making changes nothing, either way.
    const member = await connect(tenantId, 'member', { 'X-Named-Only': '1' })
    const guest = await connect(tenantId, GUEST_ROLE, { 'X-Named-Only': '' })
    expect([member.status, guest.status]).toEqual([101, 101])
    const hub = hubOf(tenantId)

    await hub.broadcast(event(tenantId, 'everyone'))
    expect(member.frames()).toHaveLength(1)
    expect(guest.frames()).toHaveLength(0)

    await hub.broadcastToUser(guest.userId, event(tenantId, 'you'))
    await hub.broadcastToUsers([guest.userId, member.userId], event(tenantId, 'you two'))
    expect(guest.frames()).toHaveLength(2)
    expect(member.frames()).toHaveLength(2)
  })

  it('R4 opens again when they are made a member, who hears the workspace', async () => {
    const tenantId = (await createTestTenant(db)).id
    const admin = await connect(tenantId, 'admin')
    const guest = await connect(tenantId, GUEST_ROLE)
    const member = await connect(tenantId, 'member')
    const promote = async (userId: string, role: string) => {
      const res = await request(
        `/api/members/${userId}`,
        {
          method: 'PATCH',
          headers: { ...admin.cookie, 'Content-Type': 'application/json' },
          body: JSON.stringify({ role }),
        },
        { env }
      )
      expect(res.status).toBe(200)
    }
    await promote(guest.userId, 'member')
    await promote(member.userId, 'admin')
    await expect.poll(() => guest.socket?.closeCode).toBe(4001)
    // Between roles that hear the same, nothing is closed.
    expect(member.socket?.closeCode).toBeNull()
  })

  it('R4 is still refused to a role the app does not declare', async () => {
    const tenantId = (await createTestTenant(db)).id
    expect((await connect(tenantId, 'a-role-since-removed')).status).toBe(403)
  })
})
