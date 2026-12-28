/**
 * The kit edits guests stand on (docs/app/guests.md): invitations any member sends to the guest role,
 * the file and upload routes narrowed for it, and its queued work running. Its socket is
 * `guest-socket.test.ts`.
 */

import { createUploadResponseSchema } from '@rocketflare/kit-contracts/uploads'
import { allTables } from '@rocketflare/kit-sdk/db'
import { memberInvitations } from '@rocketflare/kit-sdk/identity'
import {
  activityEvents,
  files,
  teamInvitations,
  tenantUsers,
} from '@rocketflare/kit-sdk/schema-symbols'
import { RecordingSendEmail } from '@rocketflare/kit-testkit/fixtures/bindings'
import {
  confirmUploadRequest,
  createTestEnv,
  createTestSession,
  createTestUser,
  createUploadRequest,
  directUpload,
  json,
  linkUserToTenant,
  putUpload,
  request,
  runQueuedJobs,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
  type TestUploadFile,
} from '@rocketflare/kit-testkit/integration'
import { makeRequestCtx } from '@rocketflare/kit-testkit/unit'
import { messageFileSchema } from '@rocketflare/shared/files/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { and, eq, inArray } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const { workspace, channel, call, url } = conversation(db)

const env = createTestEnv()
let w: Awaited<ReturnType<typeof workspace>>
let guest: Person
let room: string

async function holder(tenantId: string, role: string): Promise<Person> {
  const user = await createTestUser(db)
  await linkUserToTenant(db, user.id, tenantId, role as 'member')
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, name: user.name, headers }
}

beforeEach(async () => {
  w = await workspace()
  guest = await holder(w.tenantId, GUEST_ROLE)
  room = await channel(w.tenantId, 'private', [w.ann, guest])
})

const address = () => `guest_${crypto.randomUUID().slice(0, 8)}@example.test`

/** A domain's service sending invitations for the signed-in person. */
async function senderCtx(who: Person, role: string, on = env) {
  const user = await db.query.users.findFirst({ where: (u, ops) => ops.eq(u.id, who.id) })
  const ctx = makeRequestCtx({
    db,
    env: on,
    tenantId: w.tenantId,
    user,
    userId: who.id,
    role: role as 'member',
  })
  return { send: memberInvitations(ctx), done: () => ctx.settle() }
}

const nothingKept = async () => {}

async function invite(who: Person, email = address(), on = env) {
  const { send, done } = await senderCtx(who, 'member', on)
  const { id } = await send.invite({ email, role: GUEST_ROLE as never, keep: nothingKept })
  await done()
  return { id, email }
}

/** The accept token in the email queued for `to`. */
async function tokenSentTo(to: string): Promise<string> {
  const ids = stubs(env)
    .queue.messages.map(m => m.body as { type?: string; payload?: { emailId?: string } })
    .flatMap(job => (job.type === 'email.send' ? [job.payload?.emailId ?? ''] : []))
  const { emailOutbox } = allTables(db)
  const rows = await db.select().from(emailOutbox).where(inArray(emailOutbox.id, ids))
  const link = rows.find(row => row.recipient === to)?.link
  if (!link) throw new Error('no invitation email queued')
  return new URL(link).pathname.split('/').pop() as string
}

/** Signs in by email link where only the invited may sign up; null when the address gets nowhere. */
async function signUp(email: string): Promise<Record<string, string> | null> {
  const outbox = new RecordingSendEmail()
  const invitedOnly = createTestEnv({ SIGNUP_MODE: 'invite_only' })
  const mail = { ...invitedOnly, EMAIL_SENDER: 'cloudflare', EMAIL: outbox } as typeof invitedOnly
  await request('/auth/magic-link/request', { method: 'POST' }, { json: { email }, env: mail })
  const token = /token=([\w-]+)/.exec(outbox.sent.at(-1)?.text ?? '')?.[1]
  if (!token) return null
  const res = await request(
    '/auth/magic-link/verify',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    },
    { env: invitedOnly }
  )
  const cookie = res.headers.getSetCookie().find(c => /session[^=]*=[^;]/.test(c))
  return cookie ? { Cookie: cookie.split(';')[0] as string } : null
}

/** The invited person, signed in with no organisation. */
async function signedIn(email: string) {
  const user = await createTestUser(db, { email })
  return sessionCookieHeader(await createTestSession(db, user.id))
}

const accept = async (email: string, headers: Record<string, string>) =>
  request(`/api/invite/${await tokenSentTo(email)}/accept`, { method: 'POST', headers }, { env })

const roleOf = async (email: string) => {
  const user = await db.query.users.findFirst({ where: (u, ops) => ops.eq(u.email, email) })
  if (!user) return undefined
  const [row] = await db
    .select({ role: tenantUsers.role })
    .from(tenantUsers)
    .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, user.id)))
  return row?.role
}

/** Invitations to `email` that have not been withdrawn. */
const standing = async (email: string) =>
  (await db.select().from(teamInvitations).where(eq(teamInvitations.email, email))).filter(
    row => !row.revokedAt
  )

describe('an invitation a member sends', () => {
  it('R2 lets the person sign in by email link and become a guest, and records who sent it', async () => {
    const sender = await holder(w.tenantId, 'member')
    const { id, email } = await invite(sender)
    const session = await signUp(email)
    if (!session) throw new Error('the invited address could not sign in')

    const res = await accept(email, session)

    expect(res.status).toBe(200)
    expect(await roleOf(email)).toBe(GUEST_ROLE)
    const recorded = await db
      .select({ userId: activityEvents.userId })
      .from(activityEvents)
      .where(and(eq(activityEvents.subjectId, id), eq(activityEvents.type, 'member.invited')))
    expect(recorded).toEqual([{ userId: sender.id }])
  })

  it('R1 signs nobody up and is not accepted once its sender no longer counts as a member', async () => {
    for (const end of ['gone', 'guest'] as const) {
      const sender = await holder(w.tenantId, 'member')
      const { email } = await invite(sender)
      const theirs = and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, sender.id))
      // Written directly, so that signing up and accepting refuse it, not the revocation a removal does.
      if (end === 'gone') await db.delete(tenantUsers).where(theirs)
      else
        await db
          .update(tenantUsers)
          .set({ role: GUEST_ROLE as never })
          .where(theirs)

      expect(await signUp(email)).toBeNull()
      const res = await accept(email, await signedIn(email))
      expect(res.status).toBe(410)
      expect(await json(res)).toMatchObject({ code: 'invitation_revoked' })
      expect(await roleOf(email)).toBeUndefined()
    }
  })

  it('R1 goes to the guest role alone, and never from a guest', async () => {
    const { send } = await senderCtx(w.ann, 'member')
    for (const role of ['member', 'admin', 'owner']) {
      await expect(
        send.invite({ email: address(), role: role as never, keep: nothingKept })
      ).rejects.toMatchObject({ statusCode: 403 })
    }
    const theirs = await senderCtx(guest, GUEST_ROLE)
    await expect(
      theirs.send.invite({ email: address(), role: GUEST_ROLE as never, keep: nothingKept })
    ).rejects.toMatchObject({ statusCode: 403 })
  })

  it('R1 is not written when what the unit keeps of it fails', async () => {
    const { send } = await senderCtx(w.ann, 'member')
    const email = address()
    await expect(
      send.invite({
        email,
        role: GUEST_ROLE as never,
        keep: async () => {
          throw new Error('kept nothing')
        },
      })
    ).rejects.toThrow('kept nothing')
    expect(await standing(email)).toEqual([])
  })

  it('R1 counts against the daily limit, and is not sent again at once', async () => {
    const limited = createTestEnv({ INVITATION_EMAILS_PER_USER_PER_DAY: '1' })
    const sender = await holder(w.tenantId, 'member')
    const { id } = await invite(sender, address(), limited)
    await expect(invite(sender, address(), limited)).rejects.toMatchObject({ statusCode: 429 })
    const { send } = await senderCtx(sender, 'member', limited)
    await expect(send.resend(id)).rejects.toMatchObject({ statusCode: 429 })
  })

  it('R1 cannot touch an invitation to any other role', async () => {
    const email = address()
    const res = await request(
      '/api/invitations',
      { method: 'POST', headers: w.admin.headers },
      { json: { email, role: 'member' }, env }
    )
    expect(res.status).toBe(201)
    const { id } = await json<{ id: string }>(res)
    const { send } = await senderCtx(w.ann, 'member')
    await expect(send.resend(id)).rejects.toMatchObject({ statusCode: 404 })
    await expect(send.revoke(id)).rejects.toMatchObject({ statusCode: 404 })
  })

  it('R1 is never offered or given by the People page', async () => {
    const asAdmin = { headers: w.admin.headers }
    const email = address()
    for (const [path, method, body] of [
      ['/api/invitations', 'POST', { email, role: GUEST_ROLE }],
      ['/api/invitations/bulk', 'POST', { emails: [email], role: GUEST_ROLE }],
      [`/api/members/${w.ben.id}`, 'PATCH', { role: GUEST_ROLE }],
    ] as const) {
      const res = await request(path, { method, ...asAdmin }, { json: body, env })
      expect(res.status, path).toBe(400)
    }
    expect(await standing(email)).toEqual([])
  })

  it('R1 is listed to an admin on the People page, who can withdraw it', async () => {
    const { id, email } = await invite(w.ann)
    const listed = await request(
      '/api/invitations?pageSize=100',
      { headers: w.admin.headers },
      { env }
    )
    const { items } = await json<{ items: { id: string; role: string }[] }>(listed)
    expect(items.find(item => item.id === id)?.role).toBe(GUEST_ROLE)

    const gone = await request(
      `/api/invitations/${id}`,
      { method: 'DELETE', headers: w.admin.headers },
      { env }
    )

    expect(gone.status).toBe(204)
    expect(await standing(email)).toEqual([])
  })
})

const note: TestUploadFile = { bytes: 'plain words', name: 'notes.txt', type: 'text/plain' }
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const photo: TestUploadFile = { bytes: PNG, name: 'me.png', type: 'image/png' }

async function status(who: Person, path: string, method = 'GET') {
  const res = await request(path, { method, headers: who.headers }, { env })
  await res.arrayBuffer()
  return res.status
}

async function kitFile(target: 'avatars' | 'uploads', file = note, who = w.ann) {
  const res = await directUpload(env, who.headers, target, file)
  expect(res.status).toBeLessThan(300)
  const [row] = await db
    .select({ id: files.id })
    .from(files)
    .where(and(eq(files.ownerUserId, who.id), eq(files.scope, target)))
  return row?.id ?? ''
}

describe('a guest and files', () => {
  it('R4 sends a file into their channel and opens it', async () => {
    const res = await directUpload(env, guest.headers, 'messaging.file', note, {
      channelId: room,
      name: note.name,
    })
    expect(res.status).toBe(201)
    const sent = messageFileSchema.parse(await json(res))
    expect(await status(guest, `/api/files/${sent.id}`)).toBe(200)
  })

  it('R4 uploads to no target of the kit’s own', async () => {
    for (const target of ['avatars', 'uploads', 'documents']) {
      const res = await createUploadRequest(env, guest.headers, target, photo)
      expect(res.status, target).toBe(403)
      expect(await json(res)).toMatchObject({ code: 'role_confined' })
    }
  })

  it('R4 opens a person’s picture, and no other file of the kit’s', async () => {
    const picture = await kitFile('avatars', photo)
    const upload = await kitFile('uploads')

    expect(await status(guest, `/api/files/${picture}`)).toBe(200)
    expect(await status(guest, `/api/files/${upload}`)).toBe(404)
    expect(await status(guest, `/api/files/${upload}`, 'DELETE')).toBe(404)
    expect(await status(guest, `/api/files/${picture}`, 'DELETE')).toBe(403)
    expect(await status(w.ann, `/api/files/${upload}`)).toBe(200)
  })

  it('R4 leaves nothing behind of a file sent before they became one', async () => {
    const mover = await holder(w.tenantId, 'member')
    const asked = await createUploadRequest(env, mover.headers, 'uploads', note)
    const ticket = createUploadResponseSchema.parse(await json(asked))
    await db
      .update(tenantUsers)
      .set({ role: GUEST_ROLE as never })
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, mover.id)))
    // The Worker's own upload address asks the signed token alone; confirming asks who they are now.
    expect((await putUpload(env, ticket, note.bytes)).status).toBe(200)
    const before = stubs(env).files.objects.size

    const res = await confirmUploadRequest(env, mover.headers, ticket.uploadId)

    expect(res.status).toBe(403)
    expect(stubs(env).files.objects.size).toBe(before - 1)
  })

  it('R4 gives a role the app does not declare neither route', async () => {
    const nobody = await holder(w.tenantId, 'a-role-since-removed')
    const res = await createUploadRequest(env, nobody.headers, 'messaging.file', note, {
      channelId: room,
      name: note.name,
    })
    expect(res.status).toBe(403)
    expect(await status(nobody, `/api/files/${await kitFile('avatars', photo, w.ben)}`)).toBe(403)
  })
})

describe('a guest’s queued work', () => {
  it('R4 runs, as theirs', async () => {
    stubs(env).queue.messages.length = 0
    const res = await call(
      guest,
      'POST',
      url(room),
      { clientId: crypto.randomUUID(), body: 'hello' },
      env
    )
    expect(res.status).toBe(201)
    const theirs = stubs(env)
      .queue.messages.map(m => m.body as { type: string; actor?: { userId?: string } })
      .filter(job => job.actor?.userId === guest.id)
    expect(theirs.length).toBeGreaterThan(0)

    const ran = []
    for (const type of new Set(theirs.map(job => job.type)))
      ran.push(...(await runQueuedJobs(env, db, type)))

    expect(ran.length).toBeGreaterThan(0)
    expect(ran.filter(job => job.outcome !== 'ack')).toEqual([])
    const refused = await db
      .select({ id: activityEvents.id })
      .from(activityEvents)
      .where(and(eq(activityEvents.tenantId, w.tenantId), eq(activityEvents.type, 'job.refused')))
    expect(refused).toEqual([])
  })
})
