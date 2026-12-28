/**
 * The store reviewer's password sign-in, over the real app: off unless both secrets are set, no link for that
 * address, the demo workspace and nothing else, and the account coming back after it is deleted.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createTestEnv,
  createTestTenant,
  createTestUser,
  json,
  linkUserToTenant,
  request,
  runQueuedJobs,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { channelSchema } from '@rocketflare/shared/channels/index'
import { DELETE_ACCOUNT_JOB } from '@rocketflare/shared/delete-account/index'
import { messagePageSchema } from '@rocketflare/shared/messages/index'
import { agreementSchema } from '@rocketflare/shared/policies/index'
import { eq, inArray } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { messagingMessages } from '@/messaging/db/schema'
import { DEMO_TENANT_ID, makeDemoWorkspace } from '@/messaging/server/reviewer/demo'

const db = setupTestDatabase()
type Env = ReturnType<typeof createTestEnv>

// The tests share one database: each has a reviewer of its own.
let EMAIL = ''
let n = 0
const PASSWORD = 'a-long-enough-password'
const makeEnv = (vars = {}): Env =>
  createTestEnv({
    TENANCY_MODE: 'multi',
    SIGNUP_MODE: 'approval',
    REVIEWER_EMAIL: EMAIL,
    REVIEWER_PASSWORD: PASSWORD,
    ...vars,
  })
let env: Env
beforeEach(() => {
  n += 1
  EMAIL = `reviewer-${n}@example.test`
  env = makeEnv()
})

const BASE = '/api/hooks/messaging/reviewer'
const post = (path: string, body: object, on: Env = env) =>
  request(path, { method: 'POST' }, { env: on, json: body })
const ask = async (email: string, on: Env = env) => json(await post(BASE, { email }, on))
const signIn = (more: object = {}, on: Env = env) =>
  post(`${BASE}/sign-in`, { email: EMAIL, password: PASSWORD, ...more }, on)
const accounts = () => db.select().from(users).where(eq(users.email, EMAIL))
const code = async (res: Response) => [res.status, ((await json(res)) as { code?: string }).code]

/** Signed in, as the headers of the next request. */
async function signedIn() {
  const res = await signIn()
  expect(res.status).toBe(200)
  const cookie = res.headers.get('Set-Cookie')?.split(';')[0]
  if (!cookie) throw new Error('no session cookie')
  return { cookie }
}
async function read<T extends z.ZodType>(path: string, headers: { cookie: string }, schema: T) {
  const res = await request(path, { headers }, { env })
  expect(res.status).toBe(200)
  return schema.parse(await json(res))
}
const sessionSchema = z.object({
  user: z.object({ id: z.string(), isGlobalAdmin: z.boolean() }),
  tenant: z.object({ id: z.string(), role: z.string() }),
  tenants: z.array(z.unknown()),
})

describe('who is asked for a password', () => {
  it('R1 the reviewer’s address alone, whatever its case', async () => {
    expect(await ask(EMAIL.toUpperCase())).toEqual({ password: true })
    expect(await ask('somebody@example.test')).toEqual({ password: false })
  })

  it.each([
    ['no password', { REVIEWER_PASSWORD: '' }],
    ['no address', { REVIEWER_EMAIL: '' }],
    ['a short password', { REVIEWER_PASSWORD: 'short' }],
  ])('R2 nobody, with %s set', async (_, vars: Record<string, string>) => {
    const off = makeEnv(vars)
    expect(await ask(EMAIL, off)).toEqual({ password: false })
    const password = vars.REVIEWER_PASSWORD || PASSWORD
    expect(await code(await signIn({ password }, off))).toEqual([401, 'wrong_password'])
    expect(await accounts()).toEqual([])
  })

  it('R1 a link is made for anyone else, and never for the reviewer, with one answer', async () => {
    const tokens = allTables(db).magicLinkTokens
    const others = `somebody-${n}@example.test`
    const links = async () =>
      (
        await db
          .select()
          .from(tokens)
          .where(inArray(tokens.email, [EMAIL, others]))
      ).length
    const mine = await post('/auth/magic-link/request', { email: EMAIL })
    expect(await links()).toBe(0)
    const other = await post('/auth/magic-link/request', { email: others })
    expect(await links()).toBe(1)
    expect([mine.status, await json(mine)]).toEqual([other.status, await json(other)])
  })
})

describe('signing in with the password', () => {
  it('R1 a wrong password, or another address, opens nothing and makes nothing', async () => {
    expect(await code(await signIn({ password: `${PASSWORD}.` }))).toEqual([401, 'wrong_password'])
    expect(await code(await signIn({ email: 'somebody@example.test' }))).toEqual([
      401,
      'wrong_password',
    ])
    expect(await accounts()).toEqual([])
  })

  it('R1 opens the demo workspace as a member, with people and messages in it', async () => {
    const other = await createTestTenant(db)
    const headers = await signedIn()
    const session = await read('/auth/session', headers, sessionSchema)
    expect(session.tenant.role).toBe('member')
    expect(session.tenants).toHaveLength(1)
    expect(session.user.isGlobalAdmin).toBe(false)
    expect(session.tenant.id).not.toBe(other.id)
    const channels = await read(
      '/api/messaging/channels',
      headers,
      z.object({ items: z.array(channelSchema) })
    )
    expect(channels.items.map(channel => channel.name)).toEqual(['general'])
    const page = await read(
      `/api/messaging/channels/${channels.items[0]?.id}/messages`,
      headers,
      messagePageSchema
    )
    expect(new Set(page.items.map(message => message.author?.name)).size).toBe(2)
  })

  it('R1 lands on a path of ours only', async () => {
    const landing = async (redirectTo: string) => json(await signIn({ redirectTo }))
    expect(await landing('/auth/native?state=x')).toEqual({ location: '/auth/native?state=x' })
    expect(await landing('https://elsewhere.test/')).toEqual({ location: '/' })
    expect((await signIn()).headers.get('Location')).toBeNull()
  })

  it('R1 asks for the agreement at each sign-in, whatever the last reviewer agreed to', async () => {
    env = makeEnv({ TERMS_URL: 'https://policies.example.test/terms', TERMS_VERSION: '2026-12-28' })
    const path = '/api/messaging/agreement'
    const first = await signedIn()
    const asked = await read(path, first, agreementSchema)
    expect(asked.needed).toBe(true)
    const { termsVersion, aiCompany } = asked
    const agreed = await request(
      path,
      { method: 'PUT', headers: first },
      { env, json: { termsVersion, aiCompany, terms: true, ai: true } }
    )
    expect(agreed.status).toBe(200)
    expect((await read(path, first, agreementSchema)).needed).toBe(false)
    expect((await signIn({ password: `${PASSWORD}.` })).status).toBe(401)
    expect((await read(path, first, agreementSchema)).needed).toBe(false)
    expect((await read(path, await signedIn(), agreementSchema)).needed).toBe(true)
  })

  it('makes the demo workspace once', async () => {
    await signedIn()
    await signedIn()
    await makeDemoWorkspace(db)
    const said = await db
      .select()
      .from(messagingMessages)
      .where(eq(messagingMessages.tenantId, DEMO_TENANT_ID))
    expect(said).toHaveLength(4)
    expect(await accounts()).toHaveLength(1)
  })

  it('R1 refuses an account that belongs to another workspace, or runs the server', async () => {
    const person = await createTestUser(db, { email: EMAIL })
    await linkUserToTenant(db, person.id, (await createTestTenant(db)).id, 'member')
    expect(await code(await signIn())).toEqual([403, 'reviewer_refused'])
    await db.delete(tenantUsers).where(eq(tenantUsers.userId, person.id))
    await db.update(users).set({ isGlobalAdmin: true }).where(eq(users.id, person.id))
    expect(await code(await signIn())).toEqual([403, 'reviewer_refused'])
  })

  it('comes back after the reviewer deletes the account, and says so while it goes', async () => {
    const headers = await signedIn()
    const before = await read('/auth/session', headers, sessionSchema)
    const gone = await request(
      '/api/me',
      { method: 'DELETE', headers },
      { env, json: { confirm: 'DELETE' } }
    )
    expect(gone.ok).toBe(true)
    expect(await code(await signIn())).toEqual([409, 'account_being_deleted'])
    await runQueuedJobs(env, db, DELETE_ACCOUNT_JOB)
    expect(await accounts()).toEqual([])
    const after = await read('/auth/session', await signedIn(), sessionSchema)
    expect(after.user.id).not.toBe(before.user.id)
    expect(after.tenant).toEqual(before.tenant)
  })
})
