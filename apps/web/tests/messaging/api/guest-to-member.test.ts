/**
 * A guest becoming a full member: invited or made one by an admin. Over the kit edit in `org/invitations.ts`,
 * which lets an invitation raise a confined role. A test's name starts with the rule it proves.
 */

import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { RecordingSendEmail } from '@rocketflare/kit-testkit/fixtures/bindings'
import {
  createTestEnv,
  createTestSession,
  createTestUser,
  json,
  linkUserToTenant,
  request,
  runQueuedJobs,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { channelSchema } from '@rocketflare/shared/channels/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { joiningDomains } from '@/joining/db/schema'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const { workspace, channel, call, send, page, url } = conversation(db)
const API = '/api/messaging'

type Env = ReturnType<typeof createTestEnv>
type Guest = Person & { email: string }

const mailing = () => {
  const outbox = new RecordingSendEmail()
  const env = createTestEnv({ EMAIL_SENDER: 'cloudflare', EMAIL: outbox } as never)
  return { env, outbox }
}

async function guestOf(tenantId: string, email?: string): Promise<Guest> {
  const user = await createTestUser(db, email ? { email } : {})
  await linkUserToTenant(db, user.id, tenantId, GUEST_ROLE as 'member')
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, name: user.name, email: user.email, headers }
}

/** A workspace with a guest in `room` beside Ann, who has said something there, and a public channel. */
async function scene() {
  const w = await workspace()
  const guest = await guestOf(w.tenantId)
  const room = await channel(w.tenantId, 'private', [w.ann, guest], w.ann)
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
  await send(guest, room, 'said as a guest')
  return { ...w, guest, room, open }
}

const roleOf = async (tenantId: string, userId: string) =>
  (
    await db
      .select({ role: tenantUsers.role })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, userId)))
  )[0]?.role

const inviteAs = (who: Person, email: string, role: string, env: Env = createTestEnv()) =>
  request(
    '/api/invitations',
    { method: 'POST', headers: who.headers },
    { env, json: { email, role } }
  )

const emailOf = async (who: Person) =>
  (await db.select().from(users).where(eq(users.id, who.id)))[0]?.email ?? ''

/** Invites, reads the link out of the email, and has the guest accept it. */
async function invitedAndAccepted(admin: Person, guest: Guest) {
  const { env, outbox } = mailing()
  expect((await inviteAs(admin, guest.email.toUpperCase(), 'member', env)).status).toBe(201)
  await runQueuedJobs(env, db, 'email.send')
  const token = /\/invite\/([\w-]+)/.exec(outbox.sent.at(-1)?.text ?? '')?.[1]
  expect(token, 'no invitation email').toBeTruthy()
  const res = await request(
    `/api/invite/${token}/accept`,
    { method: 'POST', headers: guest.headers },
    { env }
  )
  expect(res.status).toBe(200)
  return { env, session: (await json(res)) as { tenant: { role: string } } }
}

/** What a member may do and a guest may not, and what they had already. */
async function expectFullMember(w: Awaited<ReturnType<typeof scene>>) {
  const mine = await call(w.guest, 'GET', `${API}/channels`)
  const { items } = (await json(mine)) as { items: unknown[] }
  expect(items.map(item => channelSchema.parse(item).id)).toContain(w.room)
  expect((await page(w.guest, w.room)).items.map(m => m.body)).toContain('said as a guest')

  expect((await call(w.guest, 'GET', `${API}/channels/browse`)).status).toBe(200)
  expect((await call(w.guest, 'GET', url(w.open))).status).toBe(200)
  const dm = await call(w.guest, 'POST', `${API}/direct-messages`, { userIds: [w.cat.id] })
  expect(dm.status).toBeLessThan(300)
}

describe('a guest becoming a full member', () => {
  it('R10 an admin invites their address, they accept, and keep their channels and messages', async () => {
    const w = await scene()
    expect((await call(w.guest, 'GET', `${API}/channels/browse`)).status).toBe(403)

    const { env, session } = await invitedAndAccepted(w.admin, w.guest)

    expect(session.tenant.role).toBe('member')
    expect(await roleOf(w.tenantId, w.guest.id)).toBe('member')
    // The live connection opened as a guest's is ended, to open again as a member's.
    expect(stubs(env).hub.broadcasts).toContainEqual({
      tenantId: w.tenantId,
      args: ['closeUser', w.guest.id],
    })
    await expectFullMember(w)
  })

  it('R10 an admin makes them a member in Settings', async () => {
    const w = await scene()
    const res = await call(w.admin, 'PATCH', `/api/members/${w.guest.id}`, { role: 'member' })
    expect(res.status).toBe(200)
    expect(await roleOf(w.tenantId, w.guest.id)).toBe('member')
    await expectFullMember(w)
  })

  it('R10 an invitation as a guest, or by a plain member, raises nobody', async () => {
    const w = await scene()
    // A guest invitation to a guest's own address: any member adds them to a channel, no more.
    const second = await channel(w.tenantId, 'private', [w.ben], w.ben)
    const added = await call(w.ben, 'POST', url(second, 'guests'), { email: w.guest.email })
    expect(added.status).toBe(201)
    expect(await roleOf(w.tenantId, w.guest.id)).toBe(GUEST_ROLE)

    expect((await inviteAs(w.ben, w.guest.email, 'member')).status).toBe(403)
    expect((await inviteAs(w.guest, w.guest.email, 'member')).status).toBe(403)
    expect((await inviteAs(w.admin, w.guest.email, GUEST_ROLE)).status).toBe(400)
    expect(await roleOf(w.tenantId, w.guest.id)).toBe(GUEST_ROLE)
  })

  it('R10 an invitation to an equal or lower role than a member holds is still refused', async () => {
    const w = await workspace()
    for (const who of [w.ben, w.admin]) {
      const res = await inviteAs(w.owner, await emailOf(who), 'member')
      expect(res.status).toBe(409)
      expect(await json(res)).toMatchObject({ code: 'already_member' })
    }
    // Nor does an invitation raise somebody who is already a member: that stays a role change.
    expect((await inviteAs(w.owner, await emailOf(w.ben), 'admin')).status).toBe(409)
  })

  it('R10 another workspace’s guest is unaffected', async () => {
    const w = await scene()
    const other = await workspace()
    await linkUserToTenant(db, w.guest.id, other.tenantId, GUEST_ROLE as 'member')

    await invitedAndAccepted(w.admin, w.guest)

    expect(await roleOf(w.tenantId, w.guest.id)).toBe('member')
    expect(await roleOf(other.tenantId, w.guest.id)).toBe(GUEST_ROLE)
    // Their address is no member's there either, so only that workspace's admin may raise it.
    expect((await inviteAs(w.admin, w.guest.email, 'member')).status).toBe(409)
  })

  it('R10 a guest whose company domain is tied to the workspace stays a guest on signing in', async () => {
    const w = await workspace()
    const domain = `co-${crypto.randomUUID().slice(0, 12)}.test`
    await db.insert(joiningDomains).values({ domain, tenantId: w.tenantId })
    const guest = await guestOf(w.tenantId, `p@${domain}`)

    const { env, outbox } = mailing()
    await request(
      '/auth/magic-link/request',
      { method: 'POST' },
      { env, json: { email: guest.email } }
    )
    const token = /token=([\w-]+)/.exec(outbox.sent.at(-1)?.text ?? '')?.[1] as string
    const signed = await request(
      '/auth/magic-link/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }).toString(),
      },
      { env }
    )

    expect(signed.headers.get('location')).not.toContain('error=')
    expect(await roleOf(w.tenantId, guest.id)).toBe(GUEST_ROLE)
  })
})
