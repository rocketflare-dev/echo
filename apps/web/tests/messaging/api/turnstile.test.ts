/**
 * Turnstile on the request for a sign-in link (`@rocketflare/shared/turnstile`), over the real app with
 * Cloudflare's answer stubbed. A test's name starts with the rule it proves.
 */
import { RecordingSendEmail } from '@rocketflare/kit-testkit/fixtures/bindings'
import {
  createTestEnv,
  createTestUser,
  json,
  request,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import {
  TURNSTILE_ACTION,
  TURNSTILE_FAILED,
  TURNSTILE_UNAVAILABLE,
} from '@rocketflare/shared/turnstile/index'
import { afterEach, describe, expect, it, vi } from 'vitest'

const db = setupTestDatabase()

const SITE = 'fake-site-key'
const SECRET = 'fake-secret-notasecret'
/** Cloudflare's documented test secret, which always passes. */
const TEST_SECRET = '1x0000000000000000000000000000000AA'

const realFetch = globalThis.fetch

/** Cloudflare's siteverify, answering what `say` says. Returns what it was asked. */
function cloudflare(say: () => Response | Promise<Response>) {
  const asked: URLSearchParams[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).startsWith('https://challenges.cloudflare.com/'))
      return realFetch(input, init)
    asked.push(init?.body as URLSearchParams)
    return say()
  })
  return asked
}
afterEach(() => vi.unstubAllGlobals())

function setUp(vars: Record<string, string> = {}) {
  const outbox = new RecordingSendEmail()
  const env = createTestEnv({
    EMAIL_SENDER: 'cloudflare',
    EMAIL: outbox,
    TURNSTILE_SITE_KEY: SITE,
    TURNSTILE_SECRET_KEY: SECRET,
    ...vars,
  } as never)
  const passed =
    (more: object = {}) =>
    () =>
      Response.json({
        success: true,
        action: TURNSTILE_ACTION,
        hostname: new URL(env.APP_URL as string).hostname,
        ...more,
      })
  const ask = async (email: string, turnstileToken?: string) => {
    const res = await request(
      '/auth/magic-link/request',
      { method: 'POST', headers: { 'cf-connecting-ip': '203.0.113.7' } },
      { env, json: { email, ...(turnstileToken && { turnstileToken }) } }
    )
    const body = (await json(res)) as { error?: string; code?: string }
    return { status: res.status, code: body.code, error: body.error }
  }
  return { env, outbox, ask, passed }
}

const someone = async () => (await createTestUser(db)).email

describe('Turnstile on the request for a sign-in link', () => {
  it('R7 is off without keys: a link is sent, Cloudflare is not asked and no site key is given', async () => {
    const asked = cloudflare(() => Response.json({ success: false }))
    const { env, outbox, ask } = setUp({ TURNSTILE_SITE_KEY: '', TURNSTILE_SECRET_KEY: '' })

    expect((await ask(await someone())).status).toBe(202)
    expect(outbox.sent).toHaveLength(1)
    expect(asked).toHaveLength(0)
    expect(await json(await request('/auth/methods', {}, { env }))).not.toHaveProperty(
      'turnstileSiteKey'
    )
  })

  it.each([
    ['the site key', { TURNSTILE_SECRET_KEY: '' }],
    ['the secret', { TURNSTILE_SITE_KEY: '' }],
  ])('R7 is off with %s alone', async (_which, vars) => {
    const asked = cloudflare(() => Response.json({ success: false }))
    const { env, outbox, ask } = setUp(vars)

    expect((await ask(await someone())).status).toBe(202)
    expect(outbox.sent).toHaveLength(1)
    expect(asked).toHaveLength(0)
    expect(await json(await request('/auth/methods', {}, { env }))).not.toHaveProperty(
      'turnstileSiteKey'
    )
  })

  it('R7 gives the page the site key when both are set', async () => {
    const { env } = setUp()
    expect(await json(await request('/auth/methods', {}, { env }))).toMatchObject({
      turnstileSiteKey: SITE,
    })
  })

  it('R7 sends a link for a good token, having told Cloudflare the secret and the address it came from', async () => {
    const { outbox, ask, passed } = setUp()
    const asked = cloudflare(passed())

    expect((await ask(await someone(), 'a-token')).status).toBe(202)
    expect(outbox.sent).toHaveLength(1)
    expect(Object.fromEntries(asked[0] ?? [])).toEqual({
      secret: SECRET,
      response: 'a-token',
      remoteip: '203.0.113.7',
    })
  })

  it('R7 sends nothing without a token', async () => {
    const { outbox, ask, passed } = setUp()
    const asked = cloudflare(passed())

    expect(await ask(await someone())).toMatchObject({ status: 400, code: TURNSTILE_FAILED })
    expect(outbox.sent).toHaveLength(0)
    expect(asked).toHaveLength(0)
  })

  it.each([
    ['a refused token', { success: false, 'error-codes': ['invalid-input-response'] }],
    ['a token used twice', { success: false, 'error-codes': ['timeout-or-duplicate'] }],
    ['a token made on another host', { hostname: 'evil.example' }],
    ['a token made for another form', { action: 'other' }],
    ['an answer with no action', { action: undefined }],
  ])('R7 sends nothing for %s', async (_what, answer) => {
    const { outbox, ask, passed } = setUp()
    cloudflare(passed(answer))

    expect(await ask(await someone(), 'a-token')).toMatchObject({
      status: 400,
      code: TURNSTILE_FAILED,
    })
    expect(outbox.sent).toHaveLength(0)
  })

  it.each([
    ['cannot be reached', () => Promise.reject(new TypeError('fetch failed'))],
    ['answers an error', () => new Response('no', { status: 500 })],
    [
      'refuses the secret',
      () => Response.json({ success: false, 'error-codes': ['invalid-input-secret'] }),
    ],
  ])('R7 says it cannot check, and sends nothing, when Cloudflare %s', async (_what, say) => {
    const { outbox, ask } = setUp()
    cloudflare(say)

    expect(await ask(await someone(), 'a-token')).toMatchObject({
      status: 503,
      code: TURNSTILE_UNAVAILABLE,
    })
    expect(outbox.sent).toHaveLength(0)
  })

  it('R7 refuses alike for an account, an unknown address and a password address', async () => {
    const reviewer = `reviewer-${crypto.randomUUID()}@example.test`
    const { outbox, ask } = setUp({
      REVIEWER_EMAIL: reviewer,
      REVIEWER_PASSWORD: 'a-long-enough-fake-password',
    })
    const answers = [
      await ask(await someone()),
      await ask(`nobody-${crypto.randomUUID()}@example.test`),
      await ask(reviewer),
    ]
    expect(answers[0]?.status).toBe(400)
    expect(answers[1]).toEqual(answers[0])
    expect(answers[2]).toEqual(answers[0])
    expect(outbox.sent).toHaveLength(0)
  })

  it('R7 takes a test secret’s fixed answer on a developer’s machine alone', async () => {
    const testAnswer = () => Response.json({ success: true, hostname: 'example.com' })

    const dev = setUp({ APP_ENV: 'development', TURNSTILE_SECRET_KEY: TEST_SECRET })
    cloudflare(testAnswer)
    expect((await dev.ask(await someone(), 'a-token')).status).toBe(202)

    const live = setUp({ APP_ENV: 'production', TURNSTILE_SECRET_KEY: TEST_SECRET })
    expect(await live.ask(await someone(), 'a-token')).toMatchObject({ code: TURNSTILE_FAILED })
    expect(live.outbox.sent).toHaveLength(0)
  })
})
