/** Signing in as the desktop app does: a browser with a session gives it a code for its own. */
import { nativeConfirmResponseSchema } from '@rocketflare/kit-contracts/identity/auth'
import {
  compatResponseSchema,
  compatRoute,
  RETURN_LINK,
  SIGNED_IN_PATH,
} from '@rocketflare/plugin-desktop/contracts'
import {
  createTestEnv,
  createTestSession,
  createTestTenant,
  createTestUser,
  json,
  linkUserToTenant,
  request,
  sessionCookieHeader,
  setupTestDatabase,
} from '@testkit/integration'
import { describe, expect, it } from 'vitest'

const db = setupTestDatabase()
const env = createTestEnv({ APP_ENV: 'production' })
const STATE = 's'.repeat(43)
const VERIFIER = 'v'.repeat(43)
/** The port the app happened to get. */
const PORT = 'http://127.0.0.1:49152/signed-in'

const base64Url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
const challenge = async () =>
  base64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(VERIFIER)))

const ask = async (redirect_uri: string) => {
  const query = new URLSearchParams({ redirect_uri, challenge: await challenge(), state: STATE })
  return (await request(`/auth/native?${query}`, { redirect: 'manual' }, { env })).status
}

async function code(who: { userId: string; tenantId: string }, cookie: Record<string, string>) {
  const res = await request(
    '/auth/native/confirm',
    { method: 'POST', headers: { Origin: env.APP_URL, ...cookie } },
    { env, json: { redirectUri: PORT, challenge: await challenge(), state: STATE, ...who } }
  )
  expect(res.status).toBe(200)
  const { redirectTo } = nativeConfirmResponseSchema.parse(await json(res))
  expect(redirectTo.startsWith(`${PORT}?`)).toBe(true)
  const answer = new URL(redirectTo).searchParams
  expect(answer.get('state')).toBe(STATE)
  return answer.get('code')
}

/** As `redeem_script` in the engine sends it, from the page at `SIGNED_IN_PATH`. */
const redeem = (body: unknown, origin = env.APP_URL) =>
  request(
    '/auth/native/redeem',
    { method: 'POST', headers: { Origin: origin } },
    { env, json: body }
  )

describe('who may ask', () => {
  it.each([
    ['the app, on any port', PORT, 302],
    ['another page of this machine', 'http://127.0.0.1:49152/other', 400],
    ['this machine by name', 'http://localhost:49152/signed-in', 400],
    ['another machine', 'http://192.0.2.1:49152/signed-in', 400],
  ])('%s', async (_name, link, status) => {
    expect(await ask(link)).toBe(status)
  })

  it('is declared without a port', () => {
    expect(new URL(RETURN_LINK).port).toBe('')
  })
})

describe('signing in', () => {
  it('gives the window a session of its own, once', async () => {
    const tenant = await createTestTenant(db)
    const user = await createTestUser(db)
    await linkUserToTenant(db, user.id, tenant.id, 'member')
    const cookie = sessionCookieHeader(await createTestSession(db, user.id, tenant.id))
    const who = { userId: user.id, tenantId: tenant.id }
    const body = { code: await code(who, cookie), verifier: VERIFIER }

    expect((await redeem({ ...body, verifier: 'x'.repeat(43) })).status).toBeGreaterThanOrEqual(400)
    const mine = { code: await code(who, cookie), verifier: VERIFIER }
    expect((await redeem(mine, 'https://evil.test')).status).toBe(403)
    const done = await redeem(mine)
    expect(done.status).toBe(204)
    expect(done.headers.get('set-cookie')).toMatch(/HttpOnly/i)
    expect((await redeem(mine)).status).toBeGreaterThanOrEqual(400)
  })

  it('ends on a page that says nothing and is not kept', async () => {
    const res = await request(SIGNED_IN_PATH, {}, { env })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('set-cookie')).toBeNull()
  })
})

describe('the versions', () => {
  it('are answered without a session, for a minute', async () => {
    const minimum = '1.0.0'
    const res = await request(
      compatRoute.path,
      {},
      { env: createTestEnv({ DESKTOP_MIN_CLIENT_VERSION: minimum }) }
    )
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
    expect(compatResponseSchema.parse(await json(res)).minimum).toBe(minimum)
  })
})
