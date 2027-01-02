/**
 * Guests (`@rocketflare/shared/guests`, docs/app/guests.md): who invites them, how they arrive, and that
 * they reach their own conversations and nothing else. A test's name starts with the rule it proves.
 * The kit edits under it are `guest-kit.test.ts`.
 */

import { teamInvitations, tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { RecordingSendEmail } from '@rocketflare/kit-testkit/fixtures/bindings'
import {
  seedDocument,
  seedEntity,
  seedFact,
} from '@rocketflare/kit-testkit/fixtures/knowledge-facts'
import { loadTestApp } from '@rocketflare/kit-testkit/fixtures/test-app'
import {
  createTestEnv,
  createTestSession,
  createTestUser,
  createUploadRequest,
  directUpload,
  json,
  linkUserToTenant,
  request,
  runQueuedJobs,
  SESSION_COOKIE_NAME,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { channelSchema } from '@rocketflare/shared/channels/index'
import { messageFileSchema } from '@rocketflare/shared/files/index'
import {
  GUEST_ROLE,
  guestInvitationsSchema,
  MESSAGING_GUESTS_ENTITY,
} from '@rocketflare/shared/guests/index'
import { messagePageSchema } from '@rocketflare/shared/messages/index'
import {
  INDEX_THREAD_JOB,
  MESSAGING_CHANNELS_ENTITY,
  messagingChangesEntity,
  PUSH_MESSAGE_JOB,
} from '@rocketflare/shared/messaging/index'
import { and, eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  messagingChannelMembers,
  messagingChannels,
  messagingGuestInvitations,
  messagingMessages,
} from '@/messaging/db/schema'
import { conversation, ids, type Person, told } from './conversation'

const db = setupTestDatabase()
const { workspace, channel, call, send, post, url, view, join } = conversation(db)
const API = '/api/messaging'

type Env = ReturnType<typeof createTestEnv>

async function guestOf(tenantId: string): Promise<Person & { email: string }> {
  const user = await createTestUser(db)
  await linkUserToTenant(db, user.id, tenantId, GUEST_ROLE as 'member')
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, name: user.name, email: user.email, headers }
}

/** A workspace with a guest in `room` beside Ann, and a public channel they are not in. */
async function scene() {
  const w = await workspace()
  const guest = await guestOf(w.tenantId)
  const room = await channel(w.tenantId, 'private', [w.ann, guest], w.ann)
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
  return { ...w, guest, room, open }
}

const address = () => `guest_${crypto.randomUUID().slice(0, 12)}@example.test`
const emailOf = async (who: Person) =>
  (await db.select().from(users).where(eq(users.id, who.id)))[0]?.email ?? ''

const get = (who: Person, path: string, env?: Env) =>
  call(who, 'GET', `${API}${path}`, undefined, env)
const invite = (who: Person, channelId: string, email: string, env?: Env) =>
  call(who, 'POST', url(channelId, 'guests'), { email }, env)

async function answered<T = unknown>(res: Promise<Response>, status = 200): Promise<T> {
  const answer = await res
  expect([answer.status, answer.status === status ? '' : await answer.clone().text()]).toEqual([
    status,
    '',
  ])
  return (status === 204 ? undefined : await json(answer)) as T
}
async function refused(res: Promise<Response>, status: number, code?: string) {
  const answer = await res
  expect(answer.status).toBe(status)
  const body = (await json(answer)) as { error: string; statusCode: number; code?: string }
  expect(body.statusCode).toBe(status)
  if (code) expect(body.code).toBe(code)
}

const waiting = async (who: Person, channelId: string) =>
  guestInvitationsSchema.parse(await answered(get(who, `/channels/${channelId}/guests`))).items

const rowsFor = (tenantId: string) =>
  db
    .select()
    .from(messagingGuestInvitations)
    .where(eq(messagingGuestInvitations.tenantId, tenantId))

const invitationsTo = (tenantId: string, email: string) =>
  db
    .select()
    .from(teamInvitations)
    .where(and(eq(teamInvitations.tenantId, tenantId), eq(teamInvitations.email, email)))

const channelsOf = async (who: Person) => {
  const { items } = await answered<{ items: unknown[] }>(get(who, '/channels'))
  return items.map(item => channelSchema.parse(item))
}

const roleOf = async (tenantId: string, userId: string) =>
  (
    await db
      .select({ role: tenantUsers.role })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, userId)))
  )[0]?.role

const takeOut = (channelId: string, who: Person) =>
  db
    .delete(messagingChannelMembers)
    .where(
      and(
        eq(messagingChannelMembers.channelId, channelId),
        eq(messagingChannelMembers.userId, who.id)
      )
    )

/** Everybody a nudge named. */
const named = (env: Env) =>
  stubs(env)
    .hub.broadcasts.filter(one => one.args.length > 2)
    .flatMap(one => [one.args[1]].flat())

// ---- Accepting an invitation, by the real paths -------------------------------------------------

const cookieValue = (res: Response, name: string) =>
  res.headers
    .getSetCookie()
    .find(c => c.startsWith(`${name}=`))
    ?.split(';')[0]
    ?.slice(name.length + 1)

const mailing = () => {
  const outbox = new RecordingSendEmail()
  const env = createTestEnv({ EMAIL_SENDER: 'cloudflare', EMAIL: outbox } as never)
  return { env, outbox }
}

/** Invite the address, and read the link out of the email it was sent. */
async function invitedToken(who: Person, channelId: string, email: string): Promise<string> {
  const { env, outbox } = mailing()
  await answered(invite(who, channelId, email, env), 201)
  await runQueuedJobs(env, db, 'email.send')
  const token = /\/invite\/([\w-]+)/.exec(outbox.sent.at(-1)?.text ?? '')?.[1]
  expect(token, 'no invitation email').toBeTruthy()
  return token as string
}

/** Signs in by the emailed link, then accepts. */
async function accept(tenantId: string, email: string, token: string): Promise<Person> {
  const { env, outbox } = mailing()
  await answered(
    request('/auth/magic-link/request', { method: 'POST' }, { json: { email }, env }),
    202
  )
  const link = /token=([\w-]+)/.exec(outbox.sent.at(-1)?.text ?? '')?.[1] as string
  const signed = await request(
    '/auth/magic-link/verify',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: link }).toString(),
    },
    { env }
  )
  const session = cookieValue(signed, SESSION_COOKIE_NAME)
  expect(session, `no session: ${signed.headers.get('location')}`).toBeTruthy()
  const headers = sessionCookieHeader(session as string)
  const res = await request(`/api/invite/${token}/accept`, { method: 'POST', headers }, { env })
  expect(res.status).toBe(200)
  const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`)
  if (!user) throw new Error('no account')
  const fresh = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, name: user.name, headers: fresh }
}

// ---- R1: inviting -------------------------------------------------------------------------------

describe('inviting a guest', () => {
  it('R1 any member of a private channel invites an outside address to it', async () => {
    const w = await scene()
    const room = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    const email = address()
    const env = createTestEnv()
    const res = await invite(w.ben, room, email.toUpperCase(), env)
    expect(res.status).toBe(201)
    expect(await json(res)).toEqual({ outcome: 'invited' })
    expect(told(env, MESSAGING_GUESTS_ENTITY)).toEqual(ids(w.ann, w.ben))
    const [sent] = await invitationsTo(w.tenantId, email)
    expect(sent?.role).toBe(GUEST_ROLE)
    const [listed] = await waiting(w.ann, room)
    expect(listed).toMatchObject({ email, invitedByName: w.ben.name, canManage: false })
    expect((await waiting(w.ben, room))[0]?.canManage).toBe(true)
  })

  it('R1 only from inside a channel, and never by a guest', async () => {
    const w = await scene()
    const email = address()
    // Read by every colleague, and theirs to invite to once they are in it.
    await refused(invite(w.cat, w.open, email), 403, 'not_in_channel')
    await refused(get(w.cat, `/channels/${w.open}/guests`), 403, 'not_in_channel')
    const dm = await channel(w.tenantId, 'dm', [w.ann, w.ben])
    await refused(invite(w.ann, dm, email), 403, 'guests_in_private_channels')
    await refused(invite(w.owner, w.room, email), 404)
    await refused(invite(w.ben, w.room, email), 404)
    await refused(invite(w.guest, w.room, email), 403, 'guests_cannot')
    await refused(get(w.guest, `/channels/${w.room}/guests`), 403, 'guests_cannot')
    await refused(invite(w.ann, w.room, await emailOf(w.ben)), 409, 'already_member')
    const anonymous = await request(url(w.room, 'guests'), { method: 'GET' })
    expect(anonymous.status).toBe(401)
    expect(await invitationsTo(w.tenantId, email)).toEqual([])
    expect(await rowsFor(w.tenantId)).toEqual([])
  })

  it('R1 an address invited as a member is left to that invitation', async () => {
    const w = await scene()
    const email = address()
    await db.insert(teamInvitations).values({
      tenantId: w.tenantId,
      email,
      role: 'member',
      tokenHash: crypto.randomUUID(),
      invitedByUserId: w.owner.id,
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    await refused(invite(w.ann, w.room, email), 409, 'already_invited')
    expect(await rowsFor(w.tenantId)).toEqual([])
  })

  it('R1 a second channel joins the waiting invitation, and a guest already is added at once', async () => {
    const w = await scene()
    const second = await channel(w.tenantId, 'private', [w.ben], w.ben)
    const email = address()
    await invitedToken(w.ann, w.room, email)
    const { env, outbox } = mailing()
    await answered(invite(w.ben, second, email, env), 201)
    await runQueuedJobs(env, db, 'email.send')
    expect(outbox.sent).toEqual([])
    expect(await invitationsTo(w.tenantId, email)).toHaveLength(1)
    expect((await waiting(w.ben, second)).map(one => one.email)).toEqual([email])
    expect(await rowsFor(w.tenantId)).toHaveLength(2)

    const added = await answered(invite(w.ben, second, w.guest.email), 201)
    expect(added).toEqual({ outcome: 'added' })
    expect((await channelsOf(w.guest)).map(c => c.id).sort()).toEqual([w.room, second].sort())
  })

  it('R1 the sender, or an owner or admin in the channel, sends it again or withdraws it', async () => {
    const w = await scene()
    await join(w.tenantId, w.room, w.ben, w.owner)
    const second = await channel(w.tenantId, 'private', [w.cat, w.owner], w.cat)
    const email = address()
    await answered(invite(w.ann, w.room, email), 201)
    await answered(invite(w.cat, second, email), 201)
    const [one] = await waiting(w.ann, w.room)
    const id = one?.id as string
    const path = (channelId: string, rest = '') =>
      `${API}/channels/${channelId}/guests/${id}${rest}`

    await refused(call(w.ben, 'DELETE', path(w.room)), 403)
    await refused(call(w.ben, 'POST', path(w.room, '/resend')), 403)
    await refused(call(w.admin, 'DELETE', path(w.room)), 404)
    await refused(call(w.guest, 'DELETE', path(w.room)), 403, 'guests_cannot')
    const elsewhere = await channel(w.tenantId, 'private', [w.ann])
    await refused(call(w.ann, 'DELETE', path(elsewhere)), 404)
    await refused(call(w.ann, 'POST', path(elsewhere, '/resend')), 404)
    const other = await scene()
    await refused(call(other.ann, 'DELETE', path(other.room)), 404)
    await refused(call(other.ann, 'DELETE', path(w.room)), 404)

    await db
      .update(teamInvitations)
      .set({ lastSentAt: new Date(0) })
      .where(eq(teamInvitations.id, id))
    await answered(call(w.owner, 'POST', path(w.room, '/resend')), 204)

    const env = createTestEnv()
    await answered(call(w.ann, 'DELETE', path(w.room), undefined, env), 204)
    expect(told(env, MESSAGING_GUESTS_ENTITY)).toEqual(ids(w.ann, w.ben, w.owner, w.guest))
    expect((await invitationsTo(w.tenantId, email))[0]?.revokedAt).toBeNull()
    expect(await waiting(w.ann, w.room)).toEqual([])
    await answered(call(w.cat, 'DELETE', path(second)), 204)
    expect((await invitationsTo(w.tenantId, email))[0]?.revokedAt).not.toBeNull()
    expect(await rowsFor(w.tenantId)).toEqual([])
    await refused(call(w.cat, 'DELETE', path(second)), 404)
  })
})

// ---- R2: arriving -------------------------------------------------------------------------------

describe('a guest arriving', () => {
  it('R2 signs in by the emailed link, accepts, and lands in that channel alone', async () => {
    const w = await scene()
    await db
      .update(messagingChannels)
      .set({ isStarting: true })
      .where(eq(messagingChannels.id, w.open))
    const second = await channel(w.tenantId, 'private', [w.ben], w.ben)
    await send(w.ann, w.room, 'said before they came')
    const email = address()
    const token = await invitedToken(w.ann, w.room, email)
    await answered(invite(w.ben, second, email), 201)
    const guest = await accept(w.tenantId, email, token)
    expect(await roleOf(w.tenantId, guest.id)).toBe(GUEST_ROLE)

    const landed = await channelsOf(guest)
    expect(landed.map(c => c.id).sort()).toEqual([w.room, second].sort())
    expect(landed.every(c => !c.unread)).toBe(true)
    expect(await waiting(w.ann, w.room)).toEqual([])
    expect(await rowsFor(w.tenantId)).toEqual([])
  })

  it('R1 any member of a public channel invites, and the guest lands in it and no other', async () => {
    const w = await scene()
    await channel(w.tenantId, 'public', [w.ann], w.ann)
    const old = await send(w.ann, w.open, 'said before they came')
    const email = address()
    const guest = await accept(w.tenantId, email, await invitedToken(w.ben, w.open, email))
    const landed = await channelsOf(guest)
    expect(landed.map(c => [c.id, c.guestIds])).toEqual([[w.open, [guest.id]]])
    const { items } = messagePageSchema.parse(
      await answered(get(guest, `/channels/${w.open}/messages`))
    )
    expect(items.map(one => one.id)).toContain(old.id)
    expect(await waiting(w.ben, w.open)).toEqual([])
  })

  it('R2 someone removed and invited again lands in what they are invited to now, not before', async () => {
    const w = await scene()
    const second = await channel(w.tenantId, 'private', [w.ben], w.ben)
    const email = address()
    const guest = await accept(w.tenantId, email, await invitedToken(w.ann, w.room, email))
    expect((await channelsOf(guest)).map(c => c.id)).toEqual([w.room])
    await db
      .delete(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, guest.id)))

    const again = await accept(w.tenantId, email, await invitedToken(w.ben, second, email))
    expect((await channelsOf(again)).map(c => c.id)).toEqual([second])
  })

  it('R2 an invitation accepted while another channel joins it still puts them in both', async () => {
    const w = await scene()
    const second = await channel(w.tenantId, 'private', [w.ben], w.ben)
    const email = address()
    await answered(invite(w.ann, w.room, email), 201)
    const [sent] = await invitationsTo(w.tenantId, email)
    const user = await createTestUser(db, { email })

    let later: Promise<Response> | undefined
    await db.transaction(async tx => {
      await tx
        .update(teamInvitations)
        .set({ acceptedAt: new Date() })
        .where(eq(teamInvitations.id, sent?.id as string))
      await tx
        .insert(tenantUsers)
        .values({ tenantId: w.tenantId, userId: user.id, role: GUEST_ROLE as 'member' })
      // It finds the invitation still waiting, and then waits for this to commit.
      later = invite(w.ben, second, email)
      await new Promise(resolve => setTimeout(resolve, 700))
    })
    expect(await answered(later as Promise<Response>, 201)).toEqual({ outcome: 'added' })
    const headers = sessionCookieHeader(await createTestSession(db, user.id, w.tenantId))
    const landed = await channelsOf({ id: user.id, name: user.name, headers })
    expect(landed.map(c => c.id).sort()).toEqual([w.room, second].sort())
  })

  it('R2 nothing is opened when whoever invited them has left the workspace first', async () => {
    const w = await scene()
    const email = address()
    const token = await invitedToken(w.ann, w.room, email)
    await db
      .delete(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, w.ann.id)))
    const user = await createTestUser(db, { email })
    const headers = sessionCookieHeader(await createTestSession(db, user.id, w.tenantId))
    const res = await request(`/api/invite/${token}/accept`, { method: 'POST', headers })
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(await roleOf(w.tenantId, user.id)).toBeUndefined()
  })
})

// ---- R3: nothing else ---------------------------------------------------------------------------

/**
 * What a signed-in guest may be answered by, and why. Every other route the app mounts must refuse them,
 * so one added later is covered: add it here only if a guest is meant to have it.
 */
const OPEN_TO_A_GUEST = [
  // Public, or checked by a token or a signature of their own, not by the session.
  /^\S+ \/(api\/(health|ready|policies)$|auth\/|oauth\/|mcp(\/|$)|\.well-known\/)/,
  /^\S+ \/api\/(hooks\/|identity\/events|integrations\/(callback|client-metadata))/,
  /^\S+ \/api\/invite\/:token/,
  /^GET \/ws$/,
  // Judges nobody: each read in it is a request of its own, refused as it is alone (`batch.test.ts`).
  /^POST \/api\/batch$/,
  // Their own account and notices, and uploads (narrowed by the kit: `guest-kit.test.ts`).
  /^\S+ \/api\/me(\/|$)/,
  /^\S+ \/api\/notifications(\/|$)/,
  /^POST \/api\/uploads(\/:id\/confirm)?$/,
  // Messaging: their own lists, settings, devices and agreement, about nobody and nothing else.
  /^GET \/api\/messaging\/(channels|people|mentions|mentions\/unread|blocks|echo-always|agreement)$/,
  /^GET \/api\/messaging\/notifications\/(settings|recent|phones)$/,
  /^PUT \/api\/messaging\/(notifications\/settings|agreement)$/,
  /^POST \/api\/messaging\/notifications\/(devices|phones)(\/remove)?$/,
  // Their own presence, and that of the people they share a conversation with alone: `presence.test.ts`.
  /^\S+ \/api\/messaging\/presence(\/(active|hidden|status))?$/,
  // The workspace's emoji and their pictures, to read alone: `custom-emoji.test.ts`.
  /^GET \/api\/messaging\/emoji(\/:id\/picture)?$/,
  // Unblocking somebody they never blocked changes nothing and says nothing.
  /^DELETE \/api\/messaging\/blocks\/:userId$/,
]

describe('what a guest reaches', () => {
  it('R3 every other route of the app refuses a signed-in guest', async () => {
    const w = await scene()
    const message = await send(w.ann, w.open, 'not theirs')
    const hidden = await channel(w.tenantId, 'private', [w.ben], w.ben)
    const some = crypto.randomUUID()
    // The whole app's own list of what it answers.
    const app = (await (await loadTestApp()).app()) as unknown as {
      routes: { method: string; path: string }[]
    }
    // A direct message with somebody they share no private channel with: they know of them, and may not.
    await channel(w.tenantId, 'dm', [w.guest, w.cat])
    const queries: Record<string, string> = {
      'GET /channels/:id/changes': '?since=0',
      'GET /notifications/recent': `?channels=${w.open}`,
      'GET /reports': '?status=open',
    }
    const routes = [
      ...new Set(
        app.routes
          .filter(route => !route.path.includes('*'))
          .flatMap(route =>
            (route.method === 'ALL' ? ['GET', 'POST'] : [route.method]).map(
              method => `${method} ${route.path}`
            )
          )
      ),
    ].filter(route => !route.startsWith('OPTIONS') && !OPEN_TO_A_GUEST.some(r => r.test(route)))
    expect(routes.length).toBeGreaterThan(200)

    /** What passes the messaging routes' own validation, so the service is what answers. */
    const bodies: Record<string, unknown> = {
      'POST /channels': { kind: 'private', name: 'mine', userIds: [] },
      'PATCH /channels/:id': { name: 'mine' },
      'PATCH /channels/:id/community': { open: false },
      'PUT /channels/:id/community/people/:userId/files': { allowed: true },
      'POST /channels/:id/members': { userIds: [w.ann.id] },
      'POST /direct-messages': { userIds: [w.cat.id] },
      'POST /channels/:id/guests': { email: address() },
      'POST /channels/:id/messages': { clientId: some, body: 'hi' },
      'PATCH /channels/:id/messages/:messageId': { body: 'hi' },
      'POST /channels/:id/messages/:messageId/answer': { askId: 'a', approve: true },
      'POST /channels/:id/read': { seq: 1 },
      'POST /channels/:id/typing': { rootId: null },
      'POST /channels/:id/messages/:messageId/thread/read': { seq: 1 },
      'PUT /channels/:id/messages/:messageId/reactions': { emoji: '👍', on: true },
      'PUT /channels/:id/notify': { level: 'all' },
      'POST /emoji': { items: [{ name: 'mine', data: 'R0lGODlh' }] },
      'POST /emoji/slack/list': { token: `xoxb-${'1'.repeat(20)}` },
      'POST /emoji/slack/import': {
        items: [{ name: 'mine', url: 'https://emoji.slack-edge.com/T1/mine.gif' }],
      },
      'POST /notifications/phones/test': { token: 'a'.repeat(40), nonce: some },
      'POST /notifications/test': { endpoint: 'https://fcm.googleapis.com/x', nonce: some },
      'PUT /echo-oversight': { on: false, notice: false },
      'PUT /chat-facts': { on: false },
      'PUT /home/items': { kind: 'mention', messageId: message.id, done: true },
      'POST /channels/:id/decisions': { messageId: message.id },
      'PUT /noticing/workspace': { decisions: false },
      'PUT /noticing/mine': { home: false },
      'PUT /earlier-answers/:messageId': { verdict: 'helped' },
      'POST /background-work/read-now': { channelId: w.open, rootId: null },
      'PUT /agreement/setting': { asks: false },
      'POST /reports': {
        kind: 'message',
        channelId: w.open,
        messageId: message.id,
        reason: 'harassment',
      },
      'POST /reports/:id/settle': { action: 'dismiss' },
      'POST /apps': { name: 'mine', channelIds: [w.open] },
      'PATCH /apps/:id': { name: 'mine' },
      'POST /apps/:id/key': { keepOld: false },
    }
    const reached: string[] = []
    // Both a public channel and a private one they are not in.
    for (const channelId of [w.open, hidden]) {
      for (const route of routes) {
        const [method, path] = route.split(' ') as [string, string]
        const filled = path
          .replace(/(messaging\/channels\/):id/, `$1${channelId}`)
          .replace(':messageId', message.id)
          .replace(':userId', w.owner.id)
          .replace(/:[A-Za-z]+/g, some)
        const key = `${method} ${path.replace(API, '')}`
        const body = bodies[key] ?? (method === 'GET' ? undefined : {})
        const res = await call(w.guest, method, `${filled}${queries[key] ?? ''}`, body)
        if (![401, 403, 404].includes(res.status)) reached.push(`${route} → ${res.status}`)
        await res.body?.cancel().catch(() => {})
      }
    }
    expect([...new Set(reached)]).toEqual([])
  }, 120_000)

  it('R3 they know only the people they share a conversation with, and no address', async () => {
    const w = await scene()
    await send(w.ann, w.room, `<@${w.ben.id}> and <@${w.ann.id}>`)
    const people = await answered<{ items: { id: string; email: string }[] }>(
      get(w.guest, '/people')
    )
    expect(people.items).toEqual([expect.objectContaining({ id: w.ann.id, email: '' })])
    const byAddress = await answered<{ items: unknown[] }>(
      get(w.guest, `/people?q=${encodeURIComponent(await emailOf(w.ann))}`)
    )
    expect(byAddress.items).toEqual([])
    expect(await answered(get(w.guest, `/people/${w.ann.id}`))).toMatchObject({ email: '' })
    await refused(get(w.guest, `/people/${w.ben.id}`), 404)
    await refused(call(w.guest, 'PUT', `${API}/blocks/${w.ben.id}`), 404)
    await refused(
      call(w.guest, 'POST', `${API}/reports`, {
        kind: 'person',
        userId: w.ben.id,
        reason: 'harassment',
      }),
      404
    )
    const members = await answered<{ items: { email: string }[] }>(
      get(w.guest, `/channels/${w.room}/members`)
    )
    expect(members.items.map(m => m.email)).toEqual(['', ''])
    const page = await answered<{ items: { mentions: { id: string }[] }[] }>(
      get(w.guest, `/channels/${w.room}/messages`)
    )
    expect(page.items[0]?.mentions.map(m => m.id)).toEqual([w.ann.id])
    const mine = await answered<{ notInChannel: unknown[] }>(
      post(w.guest, w.room, `<@${w.ben.id}> hello`),
      201
    )
    expect(mine.notInChannel).toEqual([])
    // A member still sees everyone, addresses and all.
    expect(await answered(get(w.ann, `/people/${w.ben.id}`))).toMatchObject({
      email: await emailOf(w.ben),
    })
  })

  it('R3 an old answer of Echo’s shows a guest nothing it came from, and a member all of it', async () => {
    const w = await scene()
    const cited = await send(w.ann, w.open, 'the fee is nine hundred')
    const document = await seedDocument(db, { tenantId: w.tenantId, title: 'Price list' })
    const entity = await seedEntity(db, { tenantId: w.tenantId, name: 'Kestrel' })
    const fact = await seedFact(db, {
      tenantId: w.tenantId,
      entityId: entity.id,
      documentId: document.id,
      value: 900,
      sourceKind: 'chat',
    })
    const question = await send(w.ann, w.room, 'what is the fee?')
    await db.insert(messagingMessages).values({
      tenantId: w.tenantId,
      channelId: w.room,
      clientId: crypto.randomUUID(),
      seq: 50,
      rev: 50,
      body: 'Nine hundred.',
      echoState: 'answered',
      echoQuestionId: question.id,
      echoSourceIds: [cited.id, document.id, fact.id],
      echoServices: ['Google Calendar'],
    })
    const answerFor = async (who: Person) =>
      messagePageSchema
        .parse(await answered(get(who, `/channels/${w.room}/messages`)))
        .items.find(one => one.echo)?.echo

    const theirs = await answerFor(w.ann)
    expect(theirs?.sources.map(one => one.id)).toEqual([cited.id])
    expect(theirs?.documents).toEqual([{ id: document.id, title: 'Price list' }])
    expect(theirs?.kept).toEqual([expect.objectContaining({ name: 'Kestrel' })])
    expect(theirs?.services).toEqual(['Google Calendar'])
    expect(await answerFor(w.guest)).toEqual({ state: 'answered', sources: [] })
  })

  it('R3 a guest reads the public channels they are in, and is told nothing of any other', async () => {
    const w = await scene()
    const second = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
    await join(w.tenantId, w.open, w.guest)
    const message = await send(w.ann, second, `<@${w.guest.id}> look`)
    expect((await channelsOf(w.guest)).map(c => c.id).sort()).toEqual([w.room, w.open].sort())
    await answered(get(w.guest, `/channels/${w.open}/messages`))
    await send(w.guest, w.open, 'hello all')
    await refused(get(w.guest, `/channels/${second}`), 404)
    await refused(get(w.guest, `/channels/${second}/messages`), 404)
    await refused(post(w.guest, second, 'and here?'), 404)
    await refused(
      call(w.guest, 'PUT', url(second, `messages/${message.id}/reactions`), {
        emoji: '👍',
        on: true,
      }),
      404
    )
    await refused(call(w.guest, 'POST', url(second, 'join')), 403, 'guests_cannot')
    expect(await answered(get(w.guest, '/mentions'))).toMatchObject({ items: [], unreadCount: 0 })
    const env = createTestEnv()
    await send(w.ann, second, 'after', undefined, env)
    expect(named(env)).not.toContain(w.guest.id)
  })

  it('R3 any member in a public channel takes a guest out of it at once, and nobody a colleague', async () => {
    const w = await scene()
    await join(w.tenantId, w.open, w.guest)
    const out = (who: Person, whom: Person, env?: Env) =>
      call(who, 'DELETE', url(w.open, `members/${whom.id}`), undefined, env)
    const seen = async (who: Person) =>
      channelSchema.parse(await answered(get(who, `/channels/${w.open}`)))
    expect(await seen(w.ben)).toMatchObject({ canRemoveGuests: true, canRemoveMembers: false })
    // Read without joining: told who is there, and no say in it.
    expect(await seen(w.cat)).toMatchObject({ guestIds: [w.guest.id], isMember: false })
    expect((await seen(w.cat)).canRemoveGuests).toBeUndefined()
    await refused(out(w.cat, w.guest), 403, 'cannot_remove_members')
    await refused(out(w.guest, w.ben), 403, 'guests_cannot')
    await refused(out(w.ben, w.ann), 403, 'cannot_remove_members')
    const env = createTestEnv()
    await answered(out(w.ben, w.guest, env), 204)
    // Its head counts them for whoever only reads it too.
    expect(told(env, MESSAGING_CHANNELS_ENTITY)).toEqual(
      [...ids(w.ann, w.ben, w.guest), 'everyone'].sort()
    )
    await refused(get(w.guest, `/channels/${w.open}`), 404)
    expect((await seen(w.ben)).guestIds).toBeUndefined()
    // No bar: somebody may put them back.
    await answered(call(w.ann, 'POST', url(w.open, 'members'), { userIds: [w.guest.id] }))
    await answered(get(w.guest, `/channels/${w.open}`))
  })

  it('R3 another workspace sees nothing of this one’s guests or channels', async () => {
    const w = await scene()
    const other = await scene()
    await answered(invite(w.ann, w.room, address()), 201)
    for (const who of [other.ann, other.owner, other.guest]) {
      await refused(get(who, `/channels/${w.room}`), 404)
      await refused(get(who, `/channels/${w.room}/members`), 404)
      expect((await channelsOf(who)).map(c => c.id)).not.toContain(w.room)
    }
    await refused(get(other.ann, `/channels/${w.room}/guests`), 404)
    expect(await waiting(other.ann, other.room)).toEqual([])
    await refused(invite(other.ann, w.room, address()), 404)
  })
})

// ---- R4: what they have -------------------------------------------------------------------------

describe('what a guest can do', () => {
  let posted: string[] = []
  let secret = ''
  beforeEach(async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
    ])) as CryptoKeyPair
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
    secret = Buffer.from(JSON.stringify(jwk)).toString('base64url')
    posted = []
    vi.stubGlobal('fetch', async (input: string) => {
      posted.push(String(input))
      return new Response(null, { status: 201 })
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function register(who: Person, env: Env) {
    const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`
    const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ])) as CryptoKeyPair
    const point = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer
    const keys = {
      p256dh: Buffer.from(point).toString('base64url'),
      auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url'),
    }
    const body = { endpoint, keys }
    await answered(call(who, 'POST', `${API}/notifications/devices`, body, env), 204)
    return endpoint
  }

  it('R4 their messages notify others and are indexed, and others’ notify them', async () => {
    const w = await scene()
    const env = createTestEnv({ WEB_PUSH_PRIVATE_KEY: secret })
    const ann = await register(w.ann, env)
    const guest = await register(w.guest, env)
    const ran = async (type: typeof PUSH_MESSAGE_JOB | typeof INDEX_THREAD_JOB) =>
      (await runQueuedJobs(env, db, type)).map(job => job.outcome)
    await send(w.guest, w.room, `<@${w.ann.id}> hello`, undefined, env)
    expect(await ran(PUSH_MESSAGE_JOB)).toEqual(['ack'])
    expect(posted).toEqual([ann])
    expect(await ran(INDEX_THREAD_JOB)).toEqual(['ack'])

    stubs(env).queue.messages.length = 0
    posted = []
    await send(w.ann, w.room, `<@${w.guest.id}> hello`, undefined, env)
    await ran(PUSH_MESSAGE_JOB)
    expect(posted).toEqual([guest])
  })

  it('R4 is notified of the public channels they are in, and of no other', async () => {
    const w = await scene()
    const env = createTestEnv({ WEB_PUSH_PRIVATE_KEY: secret })
    const second = await channel(w.tenantId, 'public', [w.ann], w.ann)
    await join(w.tenantId, w.open, w.guest)
    const endpoint = await register(w.guest, env)
    await send(w.ann, second, `<@${w.guest.id}> hello`, undefined, env)
    await runQueuedJobs(env, db, PUSH_MESSAGE_JOB)
    expect(posted).toEqual([])
    await send(w.ann, w.open, `<@${w.guest.id}> hello`, undefined, env)
    await runQueuedJobs(env, db, PUSH_MESSAGE_JOB)
    expect(posted).toEqual([endpoint])
  })

  it('R4 hears by name what happens in a public channel, and is sent none of its words', async () => {
    const w = await scene()
    await join(w.tenantId, w.open, w.guest)
    const changes = messagingChangesEntity(w.open)
    const env = createTestEnv()
    const message = await send(w.ann, w.open, 'the words themselves', undefined, env)
    expect(told(env, changes)).toEqual([w.guest.id, 'everyone'].sort())
    const toGuest = JSON.stringify(
      stubs(env).hub.broadcasts.filter(
        one => one.args.length > 2 && [one.args[1]].flat().includes(w.guest.id)
      )
    )
    expect(toGuest).toContain('arrived')
    expect(toGuest).not.toContain('the words themselves')
    // Colleagues in it are, as before.
    expect(JSON.stringify(stubs(env).hub.broadcasts)).toContain('the words themselves')
    for (const [method, body] of [['PATCH', { body: 'other words' }], ['DELETE']] as const) {
      const its = createTestEnv()
      const res = await call(w.ann, method, url(w.open, `messages/${message.id}`), body, its)
      expect(res.ok).toBe(true)
      expect(told(its, changes)).toEqual([w.guest.id, 'everyone'].sort())
    }
  })

  it('R4 a public channel shared is enough to write to someone directly', async () => {
    const w = await scene()
    const start = () => call(w.guest, 'POST', `${API}/direct-messages`, { userIds: [w.ben.id] })
    await refused(start(), 400, 'unknown_person')
    await join(w.tenantId, w.open, w.guest)
    await answered(start(), 201)
  })

  it('R4 threads, reactions and a direct message with someone they share a channel with', async () => {
    const w = await scene()
    const root = await send(w.ann, w.room, 'start')
    await send(w.guest, w.room, 'reply', root.id)
    await answered(
      call(w.guest, 'PUT', url(w.room, `messages/${root.id}/reactions`), { emoji: '👍', on: true })
    )
    const dm = channelSchema.parse(
      await answered(call(w.guest, 'POST', `${API}/direct-messages`, { userIds: [w.ann.id] }), 201)
    )
    expect(dm.guestIds).toEqual([w.guest.id])
    expect(dm.people.map(p => p.email)).toEqual([''])
    await send(w.guest, dm.id, 'just us')
    await send(w.ann, dm.id, 'yes')
  })

  it('R4 a direct message needs a channel shared with everyone in it, to start and to write', async () => {
    const w = await scene()
    const start = (who: Person, ...others: Person[]) =>
      call(who, 'POST', `${API}/direct-messages`, { userIds: others.map(o => o.id) })
    await refused(start(w.ben, w.guest), 403, 'guest_not_shared')
    await refused(start(w.ann, w.guest, w.ben), 403, 'guest_not_shared')
    await refused(start(w.guest, w.ben), 400, 'unknown_person')

    const dm = channelSchema.parse(await answered(start(w.ann, w.guest), 201))
    const said = await send(w.guest, dm.id, 'hi')
    const retry = { clientId: said.clientId, body: 'hi' }
    await takeOut(w.room, w.guest)
    for (const who of [w.guest, w.ann])
      await refused(post(who, dm.id, 'more'), 403, 'guest_not_shared')
    await refused(
      call(w.ann, 'POST', url(dm.id, 'typing'), { rootId: null }),
      403,
      'guest_not_shared'
    )
    // What was saved already is answered, and what was said is still there to read.
    expect((await call(w.guest, 'POST', url(dm.id), retry)).status).toBe(200)
    await answered(get(w.guest, `/channels/${dm.id}/messages`))
    expect((await start(w.ann, w.guest)).status).toBe(200)
  })
})

// ---- R5, R6, R8 ---------------------------------------------------------------------------------

describe('what a guest cannot do', () => {
  it('R5 they create, browse and join no channel, add or remove nobody and ask no Echo', async () => {
    const w = await scene()
    await join(w.tenantId, w.room, w.ben)
    const tries: [string, string, unknown?][] = [
      ['POST', '/channels', { kind: 'private', name: 'mine', userIds: [] }],
      ['GET', '/channels/browse'],
      ['POST', `/channels/${w.open}/join`],
      ['POST', `/channels/${w.room}/members`, { userIds: [w.ann.id] }],
      ['DELETE', `/channels/${w.room}/members/${w.ben.id}`],
      ['PATCH', `/channels/${w.room}`, { name: 'mine' }],
      ['DELETE', `/channels/${w.room}/picture`],
      ['POST', '/direct-messages/echo'],
      ['POST', '/direct-messages/echo/clear'],
      ['GET', `/files/${crypto.randomUUID()}/knowledge`],
      ['POST', `/files/${crypto.randomUUID()}/knowledge`],
      ['GET', '/chat-facts'],
      ['GET', `/chat-facts/source/${crypto.randomUUID()}`],
    ]
    for (const [method, path, body] of tries)
      await refused(call(w.guest, method, `${API}${path}`, body), 403, 'guests_cannot')
    // Of messaging's two upload targets, a message's file is theirs and a channel's picture is not.
    const picture = await createUploadRequest(
      createTestEnv(),
      w.guest.headers,
      'messaging.channel-picture',
      { bytes: 'png', name: 'p.png', type: 'image/png' } as never,
      { channelId: w.room }
    )
    await refused(Promise.resolve(picture), 403, 'guests_cannot')
    expect(await answered(get(w.guest, `/channels/${w.room}/settings`))).toMatchObject({
      canEdit: false,
      canChangePicture: false,
    })
    // Leaving stays theirs.
    await answered(call(w.guest, 'POST', `${API}/channels/${w.room}/leave`), 204)
  })

  it('R5 a guest is never the one who removes people, their own making or not', async () => {
    const w = await scene()
    const theirs = await channel(w.tenantId, 'private', [w.guest], w.guest)
    await join(w.tenantId, theirs, w.ann)
    await refused(call(w.guest, 'DELETE', url(theirs, `members/${w.ann.id}`)), 403, 'guests_cannot')
    expect((await view(w.ann, theirs)).canRemoveMembers).toBe(true)
    expect((await view(w.guest, theirs)).canRemoveMembers).toBe(false)
  })

  it('R1 a member puts a guest in a public or a private channel', async () => {
    const w = await scene()
    await answered(call(w.ann, 'POST', url(w.open, 'members'), { userIds: [w.guest.id] }))
    const made = channelSchema.parse(
      await answered(
        call(w.ann, 'POST', `${API}/channels`, {
          kind: 'public',
          name: `n-${crypto.randomUUID()}`,
          userIds: [w.guest.id],
        }),
        201
      )
    )
    expect(made).toMatchObject({ guestIds: [w.guest.id], canRemoveGuests: true })
    const second = await channel(w.tenantId, 'private', [w.ann], w.ann)
    await answered(call(w.ann, 'POST', url(second, 'members'), { userIds: [w.guest.id] }))
    expect(await channelsOf(w.guest)).toHaveLength(4)
  })

  it('R6 every conversation with a guest in it says who they are, to everyone', async () => {
    const w = await scene()
    const made = channelSchema.parse(
      await answered(
        call(w.ann, 'POST', `${API}/channels`, {
          kind: 'private',
          name: 'with them',
          userIds: [w.guest.id, w.ben.id],
        }),
        201
      )
    )
    expect(made.guestIds).toEqual([w.guest.id])
    for (const who of [w.ann, w.guest]) {
      const listed = await channelsOf(who)
      expect(listed.find(c => c.id === w.room)?.guestIds).toEqual([w.guest.id])
      expect((await view(who, w.room)).guestIds).toEqual([w.guest.id])
    }
    expect((await view(w.ann, w.open)).guestIds).toBeUndefined()
  })

  it('R8 a guest taken out of a channel loses it at once', async () => {
    const w = await scene()
    const env = createTestEnv()
    const root = await send(w.ann, w.room, 'start')
    const note = { bytes: 'hi', name: 'notes.txt', type: 'text/plain' }
    const uploaded = await directUpload(env, w.ann.headers, 'messaging.file', note as never, {
      channelId: w.room,
      name: note.name,
    })
    const file = messageFileSchema.parse(await json(uploaded))
    await answered(
      call(w.ann, 'POST', url(w.room), {
        clientId: crypto.randomUUID(),
        body: 'file',
        fileIds: [file.id],
      }),
      201
    )
    const open = () => call(w.guest, 'GET', `/api/files/${file.id}`, undefined, env)
    expect((await open()).status).toBe(200)

    await answered(call(w.ann, 'DELETE', url(w.room, `members/${w.guest.id}`)), 204)
    expect((await open()).status).toBe(404)
    for (const rest of ['messages', 'members', 'changes?since=0', `messages/${root.id}/thread`])
      await refused(get(w.guest, `/channels/${w.room}/${rest}`), 404)
    await refused(post(w.guest, w.room, 'still here?', undefined, env), 404)
    await refused(get(w.guest, `/people/${w.ann.id}`), 404)
    expect(await channelsOf(w.guest)).toEqual([])
    stubs(env).hub.broadcasts.length = 0
    await send(w.ann, w.room, 'gone now', undefined, env)
    expect(named(env)).not.toContain(w.guest.id)
  })
})
