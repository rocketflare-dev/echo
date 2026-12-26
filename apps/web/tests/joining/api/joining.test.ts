/**
 * Joining by company email domain, through the real sign-in paths (the magic link's confirm,
 * Google's and Microsoft's callbacks against a stubbed provider) and the real approval. A test's
 * name starts with the rule it proves. The kit's edits for this (`addressJoining`,
 * `identity/address-joining.ts`) are pinned here.
 */

import { allTables } from '@rocketflare/kit-sdk/db'
import { provisionFor } from '@rocketflare/kit-sdk/identity'
import { tenants, tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { createTestInvitation } from '@rocketflare/kit-testkit/fixtures/auth'
import { RecordingSendEmail } from '@rocketflare/kit-testkit/fixtures/bindings'
import {
  createTestEnv,
  createTestGlobalAdmin,
  createTestSession,
  createTestTenant,
  createTestUser,
  json,
  linkUserToTenant,
  request,
  SESSION_COOKIE_NAME,
  sessionCookieHeader,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { makeJobCtx } from '@rocketflare/kit-testkit/unit'
import { workspaceDomainSchema } from '@rocketflare/shared/joining/index'
import { and, eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { joiningDomains } from '@/joining/db/schema'
import { workspaceNameFor } from '@/joining/server/placement'

const db = setupTestDatabase()

let serial = 0
const unique = () => `${Date.now().toString(36)}${++serial}${Math.floor(Math.random() * 1e6)}`
/** A company of its own for each test: a domain is one workspace's across the whole database. */
const company = () => `co-${unique()}.test`
const at = (domain: string, name = 'p') => `${name}-${unique()}@${domain}`

/** The deployment's production settings, with these addresses as platform admins. */
const env = (admins: string[] = []) =>
  createTestEnv({
    SIGNUP_MODE: 'approval',
    TENANT_CREATION: 'admin_only',
    TENANCY_MODE: 'multi',
    BOOTSTRAP_ADMIN_EMAILS: admins.join(','),
  })

// ---- the providers, stubbed --------------------------------------------------------------------

interface Profile {
  sub: string
  email: string
  email_verified?: boolean
  hd?: string
}
let profile: Profile
const realFetch = globalThis.fetch
const ENTRA = 'https://login.microsoftonline.com'

const reply = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const req = new Request(input, init)
    const url = req.url
    if (
      url === 'https://oauth2.googleapis.com/token' ||
      url === `${ENTRA}/common/oauth2/v2.0/token`
    ) {
      return reply({ access_token: 'access', token_type: 'Bearer', expires_in: 3600 })
    }
    if (url === `${ENTRA}/common/v2.0/.well-known/openid-configuration`) {
      return reply({
        issuer: `${ENTRA}/{tenantid}/v2.0`,
        authorization_endpoint: `${ENTRA}/common/oauth2/v2.0/authorize`,
        token_endpoint: `${ENTRA}/common/oauth2/v2.0/token`,
        jwks_uri: `${ENTRA}/common/discovery/v2.0/keys`,
      })
    }
    if (url.startsWith('https://openidconnect.googleapis.com/')) return reply(profile)
    if (url.startsWith('https://graph.microsoft.com/v1.0/organization')) {
      const domain = profile.email.slice(profile.email.indexOf('@') + 1)
      return reply({ value: [{ verifiedDomains: [{ name: domain }] }] })
    }
    if (url.startsWith('https://graph.microsoft.com/')) {
      return reply({ id: profile.sub, mail: profile.email, userPrincipalName: profile.email })
    }
    return realFetch(input, init)
  })
})
afterEach(() => {
  vi.restoreAllMocks()
})

// ---- signing in --------------------------------------------------------------------------------

const cookieValue = (res: Response, name: string) =>
  res.headers
    .getSetCookie()
    .find(c => c.startsWith(`${name}=`))
    ?.split(';')[0]
    ?.slice(name.length + 1)

function signedIn(res: Response): string {
  const token = cookieValue(res, SESSION_COOKIE_NAME)
  expect(token, `no session: ${res.headers.get('location')}`).toBeTruthy()
  return token as string
}

/** Asks for a link and presses the confirm page's button. */
async function followLink(email: string, e = env()) {
  const outbox = new RecordingSendEmail()
  const mail = { ...e, EMAIL_SENDER: 'cloudflare', EMAIL: outbox } as typeof e
  const asked = await request(
    '/auth/magic-link/request',
    { method: 'POST' },
    { json: { email }, env: mail }
  )
  expect(asked.status).toBe(202)
  const token = /token=([\w-]+)/.exec(outbox.sent.at(-1)?.text ?? '')?.[1] as string
  return request(
    '/auth/magic-link/verify',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    },
    { env: e }
  )
}
const byLink = async (email: string, e = env()) => signedIn(await followLink(email, e))

async function byProvider(provider: 'google' | 'microsoft', who: Profile, e = env()) {
  profile = who
  const start = await request(`/auth/${provider}`, {}, { env: e })
  // The one cookie the start sets: the flow's state.
  const flow = start.headers.getSetCookie()[0]?.split(';')[0] as string
  const state = new URL(start.headers.get('location') as string).searchParams.get('state') as string
  const res = await request(
    `/auth/${provider}/callback?${new URLSearchParams({ code: 'good', state })}`,
    { headers: { Cookie: flow } },
    { env: e }
  )
  return signedIn(res)
}

const google = (email: string, hd?: string, sub = `g-${unique()}`): Profile => ({
  sub,
  email,
  email_verified: true,
  ...(hd !== undefined && { hd }),
})
const googleWorkspace = (email: string) => google(email, email.slice(email.indexOf('@') + 1))

interface Session {
  user: { id: string; isGlobalAdmin: boolean }
  tenant: { id: string; name: string; role: string } | null
  tenants: Array<{ id: string; name: string; role: string }>
  accessRequest: { status: string } | null
}
const session = async (token: string, e = env()) =>
  json<Session>(await request('/auth/session', { headers: sessionCookieHeader(token) }, { env: e }))

// ---- arranging and reading ---------------------------------------------------------------------

/** A workspace with an owner, tied to `domain`. */
async function tiedWorkspace(domain: string, status: 'active' | 'suspended' = 'active') {
  const tenant = await createTestTenant(db, { status })
  const owner = await createTestUser(db)
  await linkUserToTenant(db, owner.id, tenant.id, 'owner')
  await db.insert(joiningDomains).values({ domain, tenantId: tenant.id })
  return { tenantId: tenant.id, owner }
}

const membership = async (tenantId: string, userId: string) =>
  (
    await db
      .select({ role: tenantUsers.role })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, userId)))
  )[0]?.role

const userOf = async (email: string) =>
  (
    await db
      .select()
      .from(users)
      .where(eq(sql`lower(${users.email})`, email.toLowerCase()))
  )[0]

const requestsFor = async (email: string) => {
  const { accessRequests } = allTables(db)
  return db.select().from(accessRequests).where(eq(accessRequests.email, email.toLowerCase()))
}

const tieOf = async (domain: string) =>
  (await db.select().from(joiningDomains).where(eq(joiningDomains.domain, domain)))[0]?.tenantId

const joinedEvents = async (tenantId: string, userId: string) => {
  const { activityEvents } = allTables(db)
  return db
    .select()
    .from(activityEvents)
    .where(
      and(
        eq(activityEvents.tenantId, tenantId),
        eq(activityEvents.type, 'member.joined'),
        eq(activityEvents.subjectId, userId)
      )
    )
}

async function platformAdmin() {
  const user = await createTestGlobalAdmin(db)
  const headers = sessionCookieHeader(await createTestSession(db, user.id, null))
  return { id: user.id, headers }
}

async function approve(email: string, approval: object, e = env()) {
  const [pending] = (await requestsFor(email)).filter(r => r.status === 'pending')
  expect(pending, `no pending request for ${email}`).toBeTruthy()
  const admin = await platformAdmin()
  const res = await request(
    `/api/admin/access-requests/${pending?.id}/decide`,
    { method: 'POST', headers: admin.headers },
    { json: { decision: 'approve', approve: approval }, env: e }
  )
  expect(res.status).toBe(200)
}
const newWorkspace = () => ({ mode: 'new_org', name: `Workspace ${unique()}` })

// ---- the rules ---------------------------------------------------------------------------------

describe('joining by a proved address', () => {
  it('R4 a Google Workspace sign-in on a tied domain lands in that workspace, with no request', async () => {
    const domain = company()
    const { tenantId } = await tiedWorkspace(domain)
    const email = at(domain)
    const state = await session(await byProvider('google', googleWorkspace(email)))
    expect(state.tenant).toMatchObject({ id: tenantId, role: 'member' })
    expect(await requestsFor(email)).toEqual([])
    const [event] = await joinedEvents(tenantId, state.user.id)
    expect(event?.metadata).toMatchObject({ via: 'email_domain', provedBy: 'google' })
  })

  it('R4 a sign-in link on a tied domain joins too, whatever the case of the address', async () => {
    const domain = company()
    const { tenantId } = await tiedWorkspace(domain)
    const email = at(domain)
    const state = await session(await byLink(email.toUpperCase()))
    expect(state.tenant).toMatchObject({ id: tenantId, role: 'member' })
    expect(await requestsFor(email)).toEqual([])
  })

  it('R4 a returning person whose Google account is already linked joins, and their request closes', async () => {
    const domain = company()
    const email = at(domain)
    const who = googleWorkspace(email)
    const first = await session(await byProvider('google', who))
    expect(first.tenant).toBeNull()
    const { tenantId } = await tiedWorkspace(domain)
    const again = await session(await byProvider('google', who))
    expect(again.tenant?.id).toBe(tenantId)
    expect((await requestsFor(email)).map(r => r.status)).toEqual(['approved'])
  })

  it('R4 a returning person with a sign-in link joins, and having another workspace does not stop it', async () => {
    const domain = company()
    const user = await createTestUser(db, { email: at(domain) })
    const other = await createTestTenant(db)
    await linkUserToTenant(db, user.id, other.id, 'member')
    const { tenantId } = await tiedWorkspace(domain)
    const state = await session(await byLink(user.email))
    expect(state.tenants.map(t => t.id).sort()).toEqual([other.id, tenantId].sort())
  })

  it('R5 a Google account without that exact Workspace, or Microsoft, waits for approval', async () => {
    const domain = company()
    const { tenantId } = await tiedWorkspace(domain)
    const cases: Array<['google' | 'microsoft', string, string | undefined]> = [
      ['google', at(domain), undefined],
      ['google', at(domain), company()],
      ['google', at(domain), `${domain}.evil.test`],
      ['google', at(domain), `eu.${domain}`],
      ['microsoft', at(domain), undefined],
    ]
    for (const [provider, email, hd] of cases) {
      const state = await session(await byProvider(provider, google(email, hd)))
      expect(state.tenant, `${provider} hd=${hd}`).toBeNull()
      expect(state.accessRequest).toEqual({ status: 'pending' })
      expect(await membership(tenantId, state.user.id)).toBeUndefined()
    }
  })

  it('R5 a look-alike or sub-domain address is not the company', async () => {
    const domain = company()
    await tiedWorkspace(domain)
    for (const email of [at(`${domain}.evil.test`), at(`eu.${domain}`), at(`not${domain}`)]) {
      const state = await session(await byLink(email))
      expect(state.tenant, email).toBeNull()
      expect(state.accessRequest).toEqual({ status: 'pending' })
    }
  })

  it("R5 a linked identity asserting another address proves nothing about the account's", async () => {
    const domain = company()
    const own = at(domain)
    const sub = `g-${unique()}`
    await byProvider('google', google(own, undefined, sub))
    const { tenantId } = await tiedWorkspace(domain)
    const other = company()
    await tiedWorkspace(other)
    const state = await session(await byProvider('google', { ...googleWorkspace(at(other)), sub }))
    expect(state.tenants).toEqual([])
    expect(await membership(tenantId, state.user.id)).toBeUndefined()
  })

  it('R5 an open invitation to that workspace is left to be accepted, with its own role', async () => {
    const domain = company()
    const { tenantId, owner } = await tiedWorkspace(domain)
    const email = at(domain)
    const invite = await createTestInvitation(db, {
      tenantId,
      email,
      invitedByUserId: owner.id,
      role: 'admin',
    })
    const token = await byLink(email)
    const state = await session(token)
    expect(state.tenant).toBeNull()
    const res = await request(
      `/api/invite/${invite.token}/accept`,
      { method: 'POST', headers: sessionCookieHeader(token) },
      { env: env() }
    )
    expect(res.status).toBe(200)
    expect(await membership(tenantId, state.user.id)).toBe('admin')
  })

  it('R5 a blocked person is not signed in or joined', async () => {
    const domain = company()
    const { tenantId } = await tiedWorkspace(domain)
    const user = await createTestUser(db, { email: at(domain), blockedAt: new Date() })
    const res = await followLink(user.email)
    expect(res.headers.get('location')).toContain('error=blocked')
    expect(await membership(tenantId, user.id)).toBeUndefined()
  })

  it('R5 a suspended workspace keeps its domain and admits nobody', async () => {
    const domain = company()
    const { tenantId } = await tiedWorkspace(domain, 'suspended')
    const email = at(domain)
    // A platform admin of that company gets no second workspace for it either.
    for (const e of [env(), env([email])]) {
      const state = await session(await byLink(email, e), e)
      expect(state.tenants).toEqual([])
    }
    expect((await requestsFor(email)).map(r => r.status)).toEqual(['pending'])
    expect(await tieOf(domain)).toBe(tenantId)
  })

  it('R5 nobody joins while the Joining domain is off for the workspace', async () => {
    const domain = company()
    const { tenantId } = await tiedWorkspace(domain)
    const { domainSettings } = allTables(db)
    await db.insert(domainSettings).values({ tenantId, domain: 'joining', enabled: false })
    const state = await session(await byLink(at(domain)))
    expect(state.tenants).toEqual([])
    expect(state.accessRequest).toEqual({ status: 'pending' })
  })

  it('R5 dev login proves nothing', async () => {
    const domain = company()
    await tiedWorkspace(domain)
    const res = await request(
      '/auth/dev-login',
      { method: 'POST' },
      { json: { email: at(domain) }, env: env() }
    )
    expect((await session(signedIn(res))).tenants).toEqual([])
  })

  it('R6 someone removed from the workspace signs in again and is not back in it', async () => {
    const domain = company()
    const { tenantId, owner } = await tiedWorkspace(domain)
    const email = at(domain)
    const who = googleWorkspace(email)
    const first = await session(await byProvider('google', who))
    const headers = sessionCookieHeader(await createTestSession(db, owner.id, tenantId))
    const res = await request(
      `/api/members/${first.user.id}`,
      { method: 'DELETE', headers },
      { env: env() }
    )
    expect(res.status).toBeLessThan(300)
    for (const token of [await byProvider('google', who), await byLink(email)]) {
      expect((await session(token)).tenants).toEqual([])
    }
    expect(await membership(tenantId, first.user.id)).toBeUndefined()
  })

  it('R6 someone who left is not added back', async () => {
    const domain = company()
    const { tenantId } = await tiedWorkspace(domain)
    const email = at(domain)
    const token = await byLink(email)
    const first = await session(token)
    // Only someone who manages members can take themselves out.
    await db
      .update(tenantUsers)
      .set({ role: 'admin' })
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, first.user.id)))
    const res = await request(
      `/api/members/${first.user.id}`,
      { method: 'DELETE', headers: sessionCookieHeader(token) },
      { env: env() }
    )
    expect(res.status).toBeLessThan(300)
    expect((await session(await byLink(email))).tenants).toEqual([])
    expect(await membership(tenantId, first.user.id)).toBeUndefined()
  })

  it('R6 someone removed whose account was then deleted is not back in it, and a colleague still joins', async () => {
    const domain = company()
    const { tenantId, owner } = await tiedWorkspace(domain)
    // The address of a deleted account is remembered by a hash, which needs the key.
    const e = {
      ...env(),
      OAUTH_ENCRYPTION_KEY: 'notasecret-joining-test-key-notasecret-0123456789',
    }
    const email = at(domain)
    const first = await session(await byLink(email, e), e)
    expect(await membership(tenantId, first.user.id)).toBe('member')
    const headers = sessionCookieHeader(await createTestSession(db, owner.id, tenantId))
    const res = await request(
      `/api/members/${first.user.id}`,
      { method: 'DELETE', headers },
      { env: e }
    )
    expect(res.status).toBeLessThan(300)
    // The kit deletes only accounts that a public site made, and Echo has none: say this one was.
    await db.update(users).set({ externalOnly: true }).where(eq(users.id, first.user.id))
    const provision = provisionFor(makeJobCtx({ db, env: e }), 'joining')
    expect(await provision.deleteFormerExternal({ tenantId, userId: first.user.id })).toBe(true)
    expect(await userOf(email)).toBeUndefined()

    const again = await session(await byLink(email, e), e)
    expect(again.user.id).not.toBe(first.user.id)
    expect(again.tenants).toEqual([])
    expect(again.accessRequest?.status).toBe('pending')

    const colleague = await session(await byLink(at(domain), e), e)
    expect(colleague.tenants.map(t => t.id)).toEqual([tenantId])
  })
})

describe('tying a domain', () => {
  it('R9 approving the first person ties the domain, and a colleague joins without waiting', async () => {
    const domain = company()
    const first = at(domain, 'first')
    await byProvider('google', googleWorkspace(first))
    await approve(first, newWorkspace())
    const tenantId = await tieOf(domain)
    expect(await membership(tenantId as string, (await userOf(first))?.id as string)).toBe('owner')
    const colleague = await session(await byLink(at(domain, 'second')))
    expect(colleague.tenant).toMatchObject({ id: tenantId, role: 'member' })
  })

  it('R9 approving into an existing workspace ties nothing', async () => {
    const domain = company()
    const email = at(domain)
    await byLink(email)
    const existing = await createTestTenant(db)
    await approve(email, { mode: 'join', tenantId: existing.id })
    expect(await tieOf(domain)).toBeUndefined()
  })

  it('R9 a second approval for a tied domain succeeds and leaves the tie where it was', async () => {
    const domain = company()
    const [one, two] = [at(domain), at(domain)]
    // Both wait before either is approved.
    await byLink(one)
    await byLink(two)
    await approve(one, newWorkspace())
    const tenantId = await tieOf(domain)
    await approve(two, newWorkspace())
    expect(await tieOf(domain)).toBe(tenantId)
    expect((await requestsFor(two))[0]?.status).toBe('approved')
  })

  it('R9 public mailboxes never tie a domain', async () => {
    const email = at('gmail.com')
    await byLink(email)
    await approve(email, newWorkspace())
    expect(await tieOf('gmail.com')).toBeUndefined()
    expect((await session(await byLink(at('gmail.com')))).tenants).toEqual([])
  })

  it('R9 an address never verified ties nothing', async () => {
    const domain = company()
    const email = at(domain)
    const user = await createTestUser(db, { email, emailVerifiedAt: null })
    const { accessRequests } = allTables(db)
    await db.insert(accessRequests).values({ email, userId: user.id })
    await approve(email, newWorkspace())
    expect(await tieOf(domain)).toBeUndefined()
  })

  it('R9 deleting the workspace frees its domain', async () => {
    const domain = company()
    const { tenantId } = await tiedWorkspace(domain)
    await db.delete(tenants).where(eq(tenants.id, tenantId))
    expect(await tieOf(domain)).toBeUndefined()
  })
})

describe('the first platform admin', () => {
  it('R10 gets a workspace named from the domain, as its owner, with the domain tied', async () => {
    const domain = `acme-${unique()}.test`
    const email = at(domain, 'boss')
    const e = env([email])
    const state = await session(await byProvider('google', googleWorkspace(email), e), e)
    expect(state.user.isGlobalAdmin).toBe(true)
    expect(state.tenant).toMatchObject({
      name: workspaceNameFor(domain),
      role: 'owner',
      id: await tieOf(domain),
    })
    expect(state.tenants).toHaveLength(1)
    expect(await requestsFor(email)).toEqual([])
    const colleague = await session(await byLink(at(domain), e), e)
    expect(colleague.tenant).toMatchObject({ id: state.tenant?.id, role: 'member' })
  })

  it('R10 names a workspace from the company part of the domain', () => {
    expect(workspaceNameFor('acme-labs.test')).toBe('Acme Labs')
    expect(workspaceNameFor('acme.co.uk')).toBe('Acme')
    expect(workspaceNameFor('eu.acme.test')).toBe('Acme')
  })

  it('R10 two platform admins signing in at once end with one workspace', async () => {
    const domain = company()
    const [one, two] = [at(domain), at(domain)]
    const e = env([one, two])
    const tokens = await Promise.all([byLink(one, e), byLink(two, e)])
    const [a, b] = await Promise.all(tokens.map(token => session(token, e)))
    const tenantId = await tieOf(domain)
    expect([a?.tenant?.id, b?.tenant?.id]).toEqual([tenantId, tenantId])
    expect([a?.tenant?.role, b?.tenant?.role].sort()).toEqual(['member', 'owner'])
    const named = await db
      .select()
      .from(tenants)
      .where(eq(tenants.name, workspaceNameFor(domain)))
    expect(named).toHaveLength(1)
  })

  it('R10 without proof, on a public mailbox, or already in a workspace, nothing is created', async () => {
    const domain = company()
    const unproved = at(domain)
    const mailbox = at('gmail.com')
    const member = at(company())
    const e = env([unproved, mailbox, member])
    const elsewhere = await createTestTenant(db)
    const user = await createTestUser(db, { email: member })
    await linkUserToTenant(db, user.id, elsewhere.id, 'member')

    const a = await session(await byProvider('google', google(unproved), e), e)
    expect(a.tenants).toEqual([])
    const b = await session(await byLink(mailbox, e), e)
    expect(b.tenants).toEqual([])
    const c = await session(await byLink(member, e), e)
    expect(c.tenants.map(t => t.id)).toEqual([elsewhere.id])
    expect(await tieOf(domain)).toBeUndefined()
  })
})

describe('/api/joining/domain', () => {
  async function as(tenantId: string, role: 'owner' | 'admin' | 'member') {
    const user = await createTestUser(db)
    await linkUserToTenant(db, user.id, tenantId, role)
    return sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  }
  const read = (headers: Record<string, string>) => request('/api/joining/domain', { headers })
  const remove = (headers: Record<string, string>) =>
    request('/api/joining/domain', { method: 'DELETE', headers })

  it("R9 owners and admins see and remove their own workspace's tie; nobody loses access", async () => {
    const domain = company()
    const { tenantId } = await tiedWorkspace(domain)
    const colleague = await session(await byLink(at(domain)))
    for (const role of ['owner', 'admin'] as const) {
      const res = await read(await as(tenantId, role))
      expect(workspaceDomainSchema.parse(await json(res))).toEqual({ domain })
    }
    expect((await remove(await as(tenantId, 'admin'))).status).toBe(204)
    expect(await tieOf(domain)).toBeUndefined()
    expect(await membership(tenantId, colleague.user.id)).toBe('member')
    expect((await session(await byLink(at(domain)))).accessRequest).toEqual({ status: 'pending' })
  })

  it('R9 another workspace cannot read or remove it', async () => {
    const domain = company()
    const { tenantId } = await tiedWorkspace(domain)
    const other = await createTestTenant(db)
    const outsider = await as(other.id, 'owner')
    expect(await json(await read(outsider))).toEqual({ domain: null })
    expect((await remove(outsider)).status).toBe(204)
    expect(await tieOf(domain)).toBe(tenantId)
  })

  it('R9 a plain member gets 403, and nobody signed out gets in', async () => {
    const domain = company()
    const { tenantId } = await tiedWorkspace(domain)
    const member = await as(tenantId, 'member')
    for (const res of [await read(member), await remove(member)]) {
      expect(res.status).toBe(403)
      expect(await json(res)).toMatchObject({ statusCode: 403, error: expect.any(String) })
    }
    expect((await read({})).status).toBe(401)
    expect(await tieOf(domain)).toBe(tenantId)
  })
})

describe('across workspaces', () => {
  it('R7 a platform admin who enters a workspace they do not belong to sees no messages', async () => {
    const domain = company()
    const { tenantId, owner } = await tiedWorkspace(domain)
    const headers = sessionCookieHeader(await createTestSession(db, owner.id, tenantId))
    const post = (path: string, body: object) =>
      request(`/api/messaging${path}`, { method: 'POST', headers }, { json: body })
    const channel = await json<{ id: string }>(
      await post('/channels', { kind: 'public', name: `c-${unique()}`, userIds: [] })
    )
    const sent = await post(`/channels/${channel.id}/messages`, {
      clientId: crypto.randomUUID(),
      body: 'quarterly numbers',
    })
    expect(sent.status).toBe(201)

    // The admin, from another company, has their own workspace first.
    const adminEmail = at(company())
    const e = env([adminEmail])
    const token = await byLink(adminEmail, e)
    const entered = await request(
      `/api/admin/tenants/${tenantId}/support/enter`,
      { method: 'POST', headers: sessionCookieHeader(token) },
      { env: e }
    )
    expect(entered.status).toBe(200)
    const visiting = { headers: sessionCookieHeader(token) }
    expect((await session(token, e)).tenant).toMatchObject({ id: tenantId, role: 'support' })
    const list = await request('/api/messaging/channels', visiting, { env: e })
    expect(await list.text()).not.toContain(channel.id)
    const messages = await request(`/api/messaging/channels/${channel.id}/messages`, visiting, {
      env: e,
    })
    expect(messages.status).toBeGreaterThanOrEqual(403)
    expect(await messages.text()).not.toContain('quarterly numbers')
  })

  it('R8 a person invited to a second workspace can switch between the two', async () => {
    const domain = company()
    const { tenantId: home } = await tiedWorkspace(domain)
    const email = at(domain)
    const token = await byLink(email)
    const second = await createTestTenant(db)
    const inviter = await createTestUser(db)
    await linkUserToTenant(db, inviter.id, second.id, 'owner')
    const invite = await createTestInvitation(db, {
      tenantId: second.id,
      email,
      invitedByUserId: inviter.id,
    })
    const headers = sessionCookieHeader(token)
    const accepted = await request(
      `/api/invite/${invite.token}/accept`,
      { method: 'POST', headers },
      { env: env() }
    )
    expect(accepted.status).toBe(200)
    for (const tenantId of [home, second.id]) {
      const res = await request(
        '/auth/select-tenant',
        { method: 'POST', headers },
        { json: { tenantId }, env: env() }
      )
      expect(res.status).toBe(200)
      const state = await session(token)
      expect(state.tenant?.id).toBe(tenantId)
      expect(state.tenants).toHaveLength(2)
    }
  })
})
