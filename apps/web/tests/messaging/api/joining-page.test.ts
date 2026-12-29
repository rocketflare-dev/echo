/**
 * A community channel's page (`@rocketflare/shared/joining-page`): what it shows signed out, signing up and signing
 * in again through the real magic link, and joining. A test's name starts with the rule it proves. The kit edits
 * under it (`linkJoining`, `identity/address-joining.ts`) are pinned here.
 */

import { allTables } from '@rocketflare/kit-sdk/db'
import { files, tenants, tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { RecordingSendEmail } from '@rocketflare/kit-testkit/fixtures/bindings'
import {
  createTestEnv,
  createTestSession,
  createTestTenant,
  createTestUser,
  json,
  linkUserToTenant,
  request,
  SESSION_COOKIE_NAME,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { COMMUNITY_MAX_PEOPLE } from '@rocketflare/shared/community/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import {
  joinedCommunitySchema,
  joiningPageSchema,
  joiningStandingSchema,
} from '@rocketflare/shared/joining-page/index'
import { and, eq, sql } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  messagingChannelBars,
  messagingChannelMembers,
  messagingChannels,
} from '@/messaging/db/schema'

const db = setupTestDatabase()

let serial = 0
const unique = () => `${Date.now().toString(36)}${++serial}${Math.floor(Math.random() * 1e6)}`
const address = (domain = `out-${unique()}.test`) => `pat-${unique()}@${domain}`

/** The deployment's production settings. */
const env = () =>
  createTestEnv({
    SIGNUP_MODE: 'approval',
    TENANT_CREATION: 'admin_only',
    TENANCY_MODE: 'multi',
    BOOTSTRAP_ADMIN_EMAILS: '',
  })

afterEach(() => {
  vi.restoreAllMocks()
})

// ---- arranging ---------------------------------------------------------------------------------

async function community(
  given: { open?: boolean; about?: string; tenant?: { status?: 'active' | 'suspended' } } = {}
) {
  const tenant = await createTestTenant(db, given.tenant)
  const owner = await createTestUser(db, { name: 'Olive Owner' })
  await linkUserToTenant(db, owner.id, tenant.id, 'owner')
  const slug = `room-${unique()}`.slice(0, 40)
  const [channel] = await db
    .insert(messagingChannels)
    .values({
      tenantId: tenant.id,
      kind: 'private',
      name: 'developers',
      createdByUserId: owner.id,
      isCommunity: true,
      communitySlug: slug,
      communityAbout: given.about ?? 'Talk to us',
      communityOpen: given.open ?? true,
    })
    .returning()
  const channelId = channel?.id as string
  await db
    .insert(messagingChannelMembers)
    .values({ tenantId: tenant.id, channelId, userId: owner.id })
  return { tenantId: tenant.id, tenantName: tenant.name, owner, channelId, slug }
}
type Community = Awaited<ReturnType<typeof community>>

/** Somebody already in the workspace, in the channel or not. */
async function someone(c: Community, role: 'member' | 'guest' = 'guest', inChannel = false) {
  const user = await createTestUser(db, { email: address() })
  await linkUserToTenant(db, user.id, c.tenantId, role as 'member')
  if (inChannel) {
    await db
      .insert(messagingChannelMembers)
      .values({ tenantId: c.tenantId, channelId: c.channelId, userId: user.id })
  }
  return user
}

const close = (c: Community) =>
  db
    .update(messagingChannels)
    .set({ communityOpen: false })
    .where(eq(messagingChannels.id, c.channelId))

/** Up to the channel's limit. */
async function fill(c: Community) {
  await db.execute(sql`
    with made as (
      insert into users (email, name)
      select 'full-' || gen_random_uuid() || '@example.test', 'Filler'
      from generate_series(1, ${COMMUNITY_MAX_PEOPLE - 1}::int)
      returning id
    ), joined as (
      insert into tenant_users (tenant_id, user_id, role)
      select ${c.tenantId}::uuid, id, ${GUEST_ROLE} from made returning user_id
    )
    insert into messaging_channel_members (tenant_id, channel_id, user_id)
    select ${c.tenantId}::uuid, ${c.channelId}::uuid, user_id from joined`)
}

/** A company's domain, tied to a workspace as the joining domain ties one. */
const tie = (domain: string, tenantId: string) =>
  db.execute(sql`insert into joining_domains (domain, tenant_id) values (${domain}, ${tenantId})`)

// ---- signing in --------------------------------------------------------------------------------

const page = (slug: string) => `/community/${slug}`

/** Ask for a link as the page's form does; the mail's token, or null when none was sent. */
async function ask(email: string, redirectTo?: string, e = env()) {
  const outbox = new RecordingSendEmail()
  const mail = { ...e, EMAIL_SENDER: 'cloudflare', EMAIL: outbox } as typeof e
  const asked = await request(
    '/auth/magic-link/request',
    { method: 'POST' },
    { json: { email, redirectTo }, env: mail }
  )
  const answer = { status: asked.status, body: await asked.text() }
  const token = /token=([\w-]+)/.exec(outbox.sent.at(-1)?.text ?? '')?.[1] ?? null
  return { answer, token }
}

const press = (token: string, more: Record<string, string> = {}, e = env()) =>
  request(
    '/auth/magic-link/verify',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token, ...more }).toString(),
    },
    { env: e }
  )

function signedIn(res: Response): string {
  const token = res.headers
    .getSetCookie()
    .find(c => c.startsWith(`${SESSION_COOKIE_NAME}=`))
    ?.split(';')[0]
    ?.slice(SESSION_COOKIE_NAME.length + 1)
  expect(token, `no session: ${res.headers.get('location')}`).toBeTruthy()
  return token as string
}

/** Sign in from the page at `slug`, to where the link lands. */
async function fromPage(email: string, slug: string) {
  const { token } = await ask(email, page(slug))
  expect(token, 'no link was sent').toBeTruthy()
  const res = await press(token as string)
  return { headers: sessionCookieHeader(signedIn(res)), location: res.headers.get('location') }
}

interface Session {
  user: { id: string; name: string }
  tenant: { id: string; role: string } | null
  tenants: Array<{ id: string; role: string }>
}
const session = async (headers: Record<string, string>) =>
  json<Session>(await request('/auth/session', { headers }, { env: env() }))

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

const requestsFor = (email: string) => {
  const { accessRequests } = allTables(db)
  return db.select().from(accessRequests).where(eq(accessRequests.email, email.toLowerCase()))
}

const channelsOf = async (userId: string) =>
  (
    await db
      .select({ channelId: messagingChannelMembers.channelId })
      .from(messagingChannelMembers)
      .where(eq(messagingChannelMembers.userId, userId))
  ).map(row => row.channelId)

const publicPage = (slug: string) =>
  request(`/api/hooks/messaging/community/${slug}`, {}, { env: env() })

const standing = async (headers: Record<string, string>, slug: string) =>
  request(`/api/messaging/community/${slug}`, { headers }, { env: env() })

const joinIt = (headers: Record<string, string>, slug: string, body: object = {}) =>
  request(
    `/api/messaging/community/${slug}/join`,
    { method: 'POST', headers },
    { env: env(), json: body }
  )

async function errorOf(res: Response) {
  return [res.status, (await json<{ code?: string }>(res)).code]
}

// ---- the page, signed out ----------------------------------------------------------------------

describe('the page, signed out', () => {
  it('R6 it serves the channel, its workspace and how many are in it, and nothing else', async () => {
    const c = await community({ about: 'Ask the people who build it' })
    const res = await publicPage(c.slug)
    expect(res.status).toBe(200)
    const body = await json<Record<string, unknown>>(res)
    expect(body).toEqual({
      slug: c.slug,
      name: 'developers',
      about: 'Ask the people who build it',
      workspaceName: c.tenantName,
      people: 1,
      state: 'open',
      pictureUrl: null,
    })
    joiningPageSchema.parse(body)
    for (const hidden of [c.tenantId, c.channelId, c.owner.id, 'Olive']) {
      expect(JSON.stringify(body)).not.toContain(hidden)
    }
  })

  it('R6 the channel’s picture is served without a session, kept while its address is current', async () => {
    const c = await community()
    const e = env()
    const key = `tenants/${c.tenantId}/messaging/${unique()}`
    await stubs(e).files.put(key, new Uint8Array([1, 2, 3]), { httpMetadata: {} })
    const [file] = await db
      .insert(files)
      .values({
        tenantId: c.tenantId,
        ownerUserId: c.owner.id,
        scope: 'messaging.channel-picture',
        key,
        filename: 'channel-picture',
        contentType: 'image/png',
        sizeBytes: 3,
      })
      .returning()
    await db
      .update(messagingChannels)
      .set({ pictureFileId: file?.id })
      .where(eq(messagingChannels.id, c.channelId))
    const data = await json<{ pictureUrl: string }>(await publicPage(c.slug))
    const res = await request(data.pictureUrl, {}, { env: e })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
    const again = await request(
      data.pictureUrl,
      { headers: { 'If-None-Match': res.headers.get('etag') as string } },
      { env: e }
    )
    expect(again.status).toBe(304)
    const stale = await request(data.pictureUrl.split('?')[0] as string, {}, { env: e })
    expect(stale.headers.get('cache-control')).toBe('no-cache')
  })

  it('R8 an unknown address, a malformed one, a suspended workspace and messaging turned off give one 404', async () => {
    const suspended = await community({ tenant: { status: 'suspended' } })
    const off = await community()
    const { domainSettings } = allTables(db)
    await db
      .insert(domainSettings)
      .values({ tenantId: off.tenantId, domain: 'messaging', enabled: false })
    const real = await community()
    const answers = []
    for (const slug of [
      'nothing-here',
      'No_Such',
      real.slug.toUpperCase(),
      suspended.slug,
      off.slug,
    ]) {
      for (const path of [slug, `${slug}/picture`]) {
        const res = await publicPage(path)
        const { error, code } = await json<{ error: string; code?: string }>(res)
        answers.push(`${res.status} ${path.endsWith('picture') ? '' : error} ${code}`)
      }
    }
    expect(new Set(answers.filter((_, i) => i % 2 === 0)).size).toBe(1)
    expect(answers.every(answer => answer.startsWith('404'))).toBe(true)
  })

  it('R8 it stays when closed or full, and says so', async () => {
    const closed = await community({ open: false })
    expect((await json<{ state: string }>(await publicPage(closed.slug))).state).toBe('closed')
    const full = await community()
    await fill(full)
    expect(await json(await publicPage(full.slug))).toMatchObject({
      state: 'full',
      people: COMMUNITY_MAX_PEOPLE,
    })
  })
})

// ---- signing up --------------------------------------------------------------------------------

describe('signing up from the page', () => {
  it('R1 a new address becomes a guest there with no access request, in no channel until Join', async () => {
    const c = await community()
    const email = address()
    const { headers, location } = await fromPage(email, c.slug)
    expect(location).toBe(page(c.slug))
    const who = await session(headers)
    expect(who.tenant).toMatchObject({ id: c.tenantId, role: GUEST_ROLE })
    expect(await requestsFor(email)).toEqual([])
    expect(await channelsOf(who.user.id)).toEqual([])
    expect(joiningStandingSchema.parse(await json(await standing(headers, c.slug)))).toEqual({
      channelId: c.channelId,
      standing: 'may_join',
      askName: true,
    })
    const joined = await joinIt(headers, c.slug, { name: '  Pat Jones ' })
    expect(joinedCommunitySchema.parse(await json(joined))).toEqual({ channelId: c.channelId })
    expect(await channelsOf(who.user.id)).toEqual([c.channelId])
    expect((await userOf(email))?.name).toBe('Pat Jones')
    const { activityEvents } = allTables(db)
    const [event] = await db
      .select()
      .from(activityEvents)
      .where(
        and(
          eq(activityEvents.subjectId, who.user.id),
          eq(activityEvents.type, 'member.joined'),
          eq(activityEvents.tenantId, c.tenantId)
        )
      )
    expect(event?.metadata).toMatchObject({ via: 'page', role: GUEST_ROLE })
  })

  it('R1 the name is taken only from a guest who has joined no channel yet', async () => {
    const c = await community()
    for (const user of [await someone(c, 'member'), await someone(c, 'guest', true)]) {
      const headers = sessionCookieHeader(await createTestSession(db, user.id, c.tenantId))
      expect(await json(await standing(headers, c.slug))).toMatchObject({ askName: false })
      expect((await joinIt(headers, c.slug, { name: 'Somebody Else' })).status).toBe(200)
      expect((await userOf(user.email))?.name).toBe(user.name)
    }
  })

  it('R1 opening the link is what joins: asking for one in somebody’s name gives them nothing', async () => {
    const c = await community()
    const email = address()
    expect((await ask(email, page(c.slug))).token).toBeTruthy()
    expect(await userOf(email)).toBeUndefined()
  })

  it('R1 the return path kept with the link places them, not one changed in the form', async () => {
    const theirs = await community()
    const other = await community()
    const email = address()
    const first = await ask(email, page(theirs.slug))
    const res = await press(first.token as string, { redirectTo: page(other.slug) })
    const who = await session(sessionCookieHeader(signedIn(res)))
    expect(who.tenants.map(t => t.id)).toEqual([theirs.tenantId])

    const plain = address()
    const link = await ask(plain)
    const landed = await press(link.token as string, { redirectTo: page(theirs.slug) })
    expect((await session(sessionCookieHeader(signedIn(landed)))).tenants).toEqual([])
    expect((await requestsFor(plain)).map(r => r.status)).toEqual(['pending'])
  })

  it('R1 dev login places nobody', async () => {
    const c = await community()
    const res = await request(
      '/auth/dev-login',
      { method: 'POST' },
      { json: { email: address(), redirectTo: page(c.slug) }, env: env() }
    )
    expect((await session(sessionCookieHeader(signedIn(res)))).tenants).toEqual([])
  })

  it('R1 Google places nobody', async () => {
    const c = await community()
    const email = address()
    const real = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new Request(input, init).url
      if (url === 'https://oauth2.googleapis.com/token')
        return Response.json({ access_token: 'access', token_type: 'Bearer', expires_in: 3600 })
      if (url.startsWith('https://openidconnect.googleapis.com/'))
        return Response.json({ sub: `g-${unique()}`, email, email_verified: true })
      return real(input, init)
    })
    const e = env()
    const start = await request(
      `/auth/google?redirectTo=${encodeURIComponent(page(c.slug))}`,
      {},
      { env: e }
    )
    const flow = start.headers.getSetCookie()[0]?.split(';')[0] as string
    const state = new URL(start.headers.get('location') as string).searchParams.get('state')
    const res = await request(
      `/auth/google/callback?${new URLSearchParams({ code: 'good', state: state as string })}`,
      { headers: { Cookie: flow } },
      { env: e }
    )
    expect((await session(sessionCookieHeader(signedIn(res)))).tenants).toEqual([])
    expect(await requestsFor(email)).toHaveLength(1)
  })

  it('R1 a member keeps their role, and the session opens in the page’s workspace', async () => {
    const c = await community()
    const user = await createTestUser(db, { email: address() })
    const older = await createTestTenant(db)
    await linkUserToTenant(db, user.id, older.id, 'member')
    await linkUserToTenant(db, user.id, c.tenantId, 'admin')
    const { headers } = await fromPage(user.email, c.slug)
    expect((await session(headers)).tenant).toMatchObject({ id: c.tenantId, role: 'admin' })
  })

  it('R1 a colleague on the company’s domain comes in as a member', async () => {
    const c = await community()
    const domain = `co-${unique()}.test`
    await tie(domain, c.tenantId)
    const { headers } = await fromPage(address(domain), c.slug)
    expect((await session(headers)).tenant).toMatchObject({ id: c.tenantId, role: 'member' })
  })

  it('R1 a domain tied to another workspace gets into this one too, as a guest', async () => {
    const c = await community()
    const domain = `co-${unique()}.test`
    const home = await createTestTenant(db)
    await tie(domain, home.id)
    const email = address(domain)
    const { headers } = await fromPage(email, c.slug)
    const who = await session(headers)
    expect(who.tenant).toMatchObject({ id: c.tenantId, role: GUEST_ROLE })
    expect(await membership(home.id, who.user.id)).toBe('member')
    expect(await requestsFor(email)).toEqual([])
  })

  it('R1 someone removed from the workspace is not put back', async () => {
    const c = await community()
    const email = address()
    const { headers } = await fromPage(email, c.slug)
    const who = await session(headers)
    const owner = sessionCookieHeader(await createTestSession(db, c.owner.id, c.tenantId))
    const removed = await request(
      `/api/members/${who.user.id}`,
      { method: 'DELETE', headers: owner },
      { env: env() }
    )
    expect(removed.status).toBeLessThan(300)
    const again = await fromPage(email, c.slug)
    expect((await session(again.headers)).tenants).toEqual([])
    expect(await membership(c.tenantId, who.user.id)).toBeUndefined()
  })

  it('R1 a workspace with messaging turned off takes nobody', async () => {
    const c = await community()
    const { domainSettings } = allTables(db)
    await db
      .insert(domainSettings)
      .values({ tenantId: c.tenantId, domain: 'messaging', enabled: false })
    const { headers } = await fromPage(address(), c.slug)
    expect((await session(headers)).tenants).toEqual([])
  })
})

// ---- signing in again, closed and full ---------------------------------------------------------

describe('signing in again, and a channel that takes nobody new', () => {
  it('R8 a returning person signs in from the same page and is in it', async () => {
    const c = await community()
    const email = address()
    const first = await fromPage(email, c.slug)
    await joinIt(first.headers, c.slug, { name: 'Pat' })
    const again = await fromPage(email, c.slug)
    expect(again.location).toBe(page(c.slug))
    expect((await session(again.headers)).tenant?.id).toBe(c.tenantId)
    expect(await json(await standing(again.headers, c.slug))).toEqual({
      channelId: c.channelId,
      standing: 'in',
      askName: false,
    })
  })

  it('R8 closed, a link goes only to someone already in the workspace, with the same answer', async () => {
    const c = await community()
    const inside = await someone(c, 'guest', true)
    await close(c)
    const theirs = await ask(inside.email.toUpperCase(), page(c.slug))
    const stranger = address()
    const nobody = await ask(stranger, page(c.slug))
    expect(theirs.token).toBeTruthy()
    expect(nobody.token).toBeNull()
    expect(nobody.answer).toEqual(theirs.answer)
    expect(nobody.answer.status).toBe(202)
    const res = await press(theirs.token as string)
    expect((await session(sessionCookieHeader(signedIn(res)))).tenant?.id).toBe(c.tenantId)
    expect(await userOf(stranger)).toBeUndefined()
  })

  it('R8 full is as closed', async () => {
    const c = await community()
    await fill(c)
    const nobody = await ask(address(), page(c.slug))
    expect(nobody.token).toBeNull()
    expect(nobody.answer.status).toBe(202)
    const user = await someone(c)
    expect((await ask(user.email, page(c.slug))).token).toBeTruthy()
    const headers = sessionCookieHeader(await createTestSession(db, user.id, c.tenantId))
    expect(await json(await standing(headers, c.slug))).toMatchObject({ standing: 'full' })
    expect(await errorOf(await joinIt(headers, c.slug))).toEqual([409, 'community_full'])
  })

  it('R8 a link asked for before it closed adds nobody', async () => {
    const c = await community()
    const link = await ask(address(), page(c.slug))
    await close(c)
    const res = await press(link.token as string)
    expect((await session(sessionCookieHeader(signedIn(res)))).tenants).toEqual([])
  })

  it('R1 closed and removed are refused at Join, and a refused name is not saved', async () => {
    const c = await community()
    const user = await someone(c)
    const headers = sessionCookieHeader(await createTestSession(db, user.id, c.tenantId))
    await db
      .insert(messagingChannelBars)
      .values({ tenantId: c.tenantId, channelId: c.channelId, userId: user.id })
    expect(await errorOf(await joinIt(headers, c.slug, { name: 'New' }))).toEqual([
      403,
      'community_removed',
    ])
    await db.delete(messagingChannelBars).where(eq(messagingChannelBars.userId, user.id))
    await close(c)
    expect(await errorOf(await joinIt(headers, c.slug, { name: 'New' }))).toEqual([
      409,
      'community_closed',
    ])
    expect((await userOf(user.email))?.name).toBe(user.name)
  })

  it('R1 another workspace gets the 404 an unknown page gives, and no session is a 401', async () => {
    const c = await community()
    const elsewhere = await community()
    const headers = sessionCookieHeader(
      await createTestSession(db, elsewhere.owner.id, elsewhere.tenantId)
    )
    expect((await standing(headers, c.slug)).status).toBe(404)
    expect((await joinIt(headers, c.slug)).status).toBe(404)
    expect((await standing(headers, 'nothing-here')).status).toBe(404)
    expect((await standing({}, c.slug)).status).toBe(401)
    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, c.tenantId))
    expect(tenant?.status).toBe('active')
  })
})
