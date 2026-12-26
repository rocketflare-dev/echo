/**
 * Pairing the Preview app, through the app. A code opens the project in Preview: it must exist on a
 * development server only, come from the developer's own machine, work once, and not outlive a minute.
 */
import type { PublicCtx } from '@rocketflare/kit-sdk/public'
import {
  type PreviewProject,
  previewStatusRoute,
  redeemPreviewRoute,
  startPreviewRoute,
} from '@rocketflare/plugin-mobile/contracts'
import { redeemPreview, startPreview } from '@rocketflare/plugin-mobile/server'
import { signPreview } from '@rocketflare/plugin-mobile/testing'
import { createTestEnv, json, request } from '@testkit/integration'
import { afterEach, describe, expect, it, vi } from 'vitest'

const KEY = 'a-key-only-this-machine-has-0123456789'
const PROJECT: PreviewProject = {
  name: 'Orders',
  colors: {
    background: '#ffffff',
    surface: '#ffffff',
    text: '#000000',
    muted: '#666666',
    line: '#dddddd',
    brand: '#0055aa',
    onBrand: '#ffffff',
    danger: '#aa0000',
  },
  nativeRoutes: { '/chat/:id': '/conversation/:id' },
  pages: [{ label: 'Documents', path: '/documents' }],
}

type Env = ReturnType<typeof createTestEnv>
const server = (vars: Record<string, string | undefined> = {}) =>
  createTestEnv({ OAUTH_ENCRYPTION_KEY: KEY, ...vars })
const post = (env: Env, path: string, body: unknown) =>
  request(path, { method: 'POST', body: JSON.stringify(body), headers: JSON_TYPE }, { env })
const JSON_TYPE = { 'Content-Type': 'application/json' }

const start = async (env: Env, key = KEY) =>
  post(env, startPreviewRoute.path, { signed: await signPreview(key, PROJECT) })
const pair = async (env: Env) => startPreviewRoute.response.parse(await json(await start(env))).code
const redeem = (env: Env, code: string) => post(env, redeemPreviewRoute.path, { code })
/** Every file the server holds: its name and what is in it. */
async function kept(env: Env): Promise<string[]> {
  const { objects } = await env.FILES.list()
  return Promise.all(
    objects.map(async o => `${o.key} ${await env.FILES.get(o.key).then(f => f?.text())}`)
  )
}

afterEach(() => {
  vi.useRealTimers()
})

describe('pairing the Preview app', () => {
  it('gives the project to whoever has the code, and nothing that signs anyone in', async () => {
    const env = server()
    const started = await start(env)
    expect(started.status).toBe(200)
    const { code, address } = startPreviewRoute.response.parse(await json(started))
    expect(address).toBe(new URL(env.APP_URL).origin)
    const res = await redeem(env, code)
    expect(res.status).toBe(200)
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(redeemPreviewRoute.response.parse(await json(res)).project).toEqual(PROJECT)
  })

  it.each([
    ['production', 'production'],
    ['staging', 'staging'],
    ['a server that does not say what it is', undefined],
  ])('does not exist on %s', async (_, APP_ENV) => {
    const dev = server()
    const code = await pair(dev)
    const env = { ...dev, APP_ENV } as Env
    expect((await request(previewStatusRoute.path, {}, { env })).status).toBe(404)
    expect((await start(env)).status).toBe(404)
    expect((await redeem(env, code)).status).toBe(404)
    // Nor does it say what is wrong with a request.
    expect((await post(env, redeemPreviewRoute.path, { code: 1 })).status).toBe(404)
  })

  it('is refused by the service itself, whatever route calls it', async () => {
    const ctx = {
      config: { APP_ENV: 'production', OAUTH_ENCRYPTION_KEY: KEY },
      env: { APP_ENV: 'production' },
      notFound: () => {
        throw Object.assign(new Error(), { statusCode: 404 })
      },
    } as unknown as PublicCtx
    const signed = await signPreview(KEY, PROJECT)
    await expect(startPreview(ctx, { signed })).rejects.toMatchObject({ statusCode: 404 })
    await expect(redeemPreview(ctx, { code: '0'.repeat(12) })).rejects.toMatchObject({
      statusCode: 404,
    })
  })

  it('starts only for someone with this machine’s key', async () => {
    const env = server()
    expect((await start(env, 'another-key-of-somebody-else-0123456')).status).toBe(403)
    expect((await post(env, startPreviewRoute.path, { signed: 'x.y' })).status).toBe(403)
    expect(await kept(env)).toEqual([])
  })

  it('does not take the same signed request a minute later', async () => {
    const env = server()
    vi.useFakeTimers({ toFake: ['Date'] })
    const signed = await signPreview(KEY, PROJECT)
    vi.advanceTimersByTime(60_000)
    expect((await post(env, startPreviewRoute.path, { signed })).status).toBe(403)
  })

  it('takes a code once, even from two phones at the same moment', async () => {
    const env = server()
    const code = await pair(env)
    const answers = await Promise.all(Array.from({ length: 5 }, () => redeem(env, code)))
    expect(answers.map(r => r.status).sort()).toEqual([200, 403, 403, 403, 403])
    expect((await redeem(env, code)).status).toBe(403)
  })

  it('takes a code for sixty seconds', async () => {
    const env = server()
    vi.useFakeTimers({ toFake: ['Date'] })
    const [early, late] = [await pair(env), 59_000]
    vi.advanceTimersByTime(late)
    expect((await redeem(env, early)).status).toBe(200)
    const code = await pair(env)
    vi.advanceTimersByTime(60_000)
    expect((await redeem(env, code)).status).toBe(403)
  })

  it('drops the last code when a new one is shown', async () => {
    const env = server()
    const first = await pair(env)
    const second = await pair(env)
    expect((await redeem(env, first)).status).toBe(403)
    expect((await redeem(env, second)).status).toBe(200)
  })

  it('keeps no code anywhere it could be read', async () => {
    const env = server()
    const code = await pair(env)
    const files = await kept(env)
    expect(files).toHaveLength(1)
    expect(files.join()).toContain(PROJECT.name)
    expect(files.join()).not.toContain(code)
    const refused = await json(await redeem(env, 'ZZZZZZZZZZZZ'))
    expect(JSON.stringify(refused)).not.toContain('ZZZZZZZZZZZZ')
  })
})
