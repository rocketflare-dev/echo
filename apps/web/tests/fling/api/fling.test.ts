/**
 * Fling in Echo (`@rocketflare/shared/fling`): a person's flings, asked of a stand-in Fling with their own
 * connection, and the kit edits under it (`requestIntegrations`, `integrationStanding`, `framePage`).
 */

import { allTables } from '@rocketflare/kit-sdk/db'
import {
  createTestEnv,
  createTestSession,
  createTestUser,
  json,
  linkUserToTenant,
  sessionCookieHeader,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { connectAs, fakeVendor, type VendorCall } from '@rocketflare/kit-testkit/integrations'
import {
  flingCardsSchema,
  flingFrameUrl,
  flingListSchema,
  flingStatusSchema,
} from '@rocketflare/shared/fling/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flingIntegration } from '@/fling/server/integration'
import { conversation, type Person } from '../../messaging/api/conversation'

const db = setupTestDatabase()
const { workspace, call } = conversation(db)

const HOST = 'fling.example.com'
const ADDRESS = `https://${HOST}`
const SITES = 'flings.example.com'
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const WHEN = '2026-12-01T10:00:00.000Z'

const env = () =>
  createTestEnv({
    FEATURES_ENABLED: 'integrations',
    OAUTH_ENCRYPTION_KEY: 'testkit-integrations-key-0123456789-abcdefghijklmnopqrstuvwxyz',
  })

/** What the stand-in is told to be. */
const fling = {
  down: false,
  /** When set, it answers only once this has ended. */
  slow: null as Promise<void> | null,
  capabilities: {} as Record<string, boolean>,
  embed: '',
  sitesDomain: SITES,
  tools: [] as string[],
  picture: { type: 'image/png', bytes: PNG as Uint8Array },
}

const token = (request: VendorCall) => request.headers.get('authorization')?.replace('Bearer ', '')
const answering = (answer: (request: VendorCall) => unknown) => async (request: VendorCall) => {
  await fling.slow
  return fling.down ? new Response('broken', { status: 500 }) : answer(request)
}
const site = (name: string, more: object = {}) => ({
  name,
  url: `https://${name}.${SITES}/`,
  updatedAt: WHEN,
  ...more,
})

const vendor = fakeVendor({
  hosts: [HOST],
  routes: {
    'GET /.well-known/fling': answering(() => ({
      appOrigin: ADDRESS,
      sitesDomain: fling.sitesDomain,
      capabilities: fling.capabilities,
    })),
    'GET /api/sites': answering(request => ({
      sites: [site(`mine-${token(request)}`, { thumbnail: { updatedAt: WHEN } }), site('both')],
      cursor: 'next',
    })),
    'GET /api/shared': answering(() => ({
      sites: [site('both', { owner: 'Ann' }), site('theirs', { owner: 'Ben' })],
    })),
    // Each reader may open only what is theirs.
    'POST /api/cards': answering(request => ({
      cards: (JSON.parse(request.body ?? '{}').urls as string[]).map(url =>
        url.includes(`${token(request)}`.replace('tok-', ''))
          ? {
              name: `secret-${token(request)}`,
              url,
              path: '/',
              review: false,
              access: 'private',
              publishedAt: WHEN,
            }
          : null
      ),
    })),
    'GET /api/sites/plan/thumbnail': answering(
      () =>
        new Response(fling.picture.bytes as Uint8Array<ArrayBuffer>, {
          headers: { 'content-type': fling.picture.type, 'set-cookie': 'a=b' },
        })
    ),
    // Its MCP server, as an older client meets it: it knows nothing newer than `initialize`.
    'POST /mcp': answering(request => {
      const { id, method, params } = JSON.parse(request.body ?? '{}')
      if (id === undefined) return new Response(null, { status: 202 })
      const result = {
        initialize: {
          protocolVersion: params?.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'fling', version: '1' },
        },
        'tools/list': {
          tools: fling.tools.map(name => ({ name, inputSchema: { type: 'object' } })),
        },
      }[method as string]
      return result
        ? { jsonrpc: '2.0', id, result }
        : Response.json(
            { jsonrpc: '2.0', id, error: { code: -32601, message: 'no' } },
            { status: 400 }
          )
    }),
    'POST /oauth/revoke': answering(() => new Response(null, { status: 200 })),
    'POST /api/embed': answering(() =>
      Response.json({ url: fling.embed, expiresAt: WHEN }, { status: 201 })
    ),
  },
})

beforeEach(() => {
  Object.assign(fling, {
    down: false,
    slow: null,
    capabilities: { connectedApps: true, embed: true, webhooks: true, comments: true },
    sitesDomain: SITES,
    tools: [],
    embed: `${ADDRESS}/auth/embed?t=a&x="<b>`,
    picture: { type: 'image/png', bytes: PNG },
  })
  vendor.reset()
  vi.stubGlobal('fetch', vendor.fetch)
})
afterEach(() => vi.unstubAllGlobals())

async function connect(tenantId: string, who: Person, access: string) {
  const { connection } = await connectAs(
    db,
    { id: tenantId },
    { id: who.id },
    flingIntegration,
    { access },
    { baseUrl: ADDRESS }
  )
  return connection
}

/** A workspace where Ann and Ben have each connected their own Fling account; Cat has not. */
async function world() {
  const w = await workspace()
  await connect(w.tenantId, w.ann, 'tok-ann')
  await connect(w.tenantId, w.ben, 'tok-ben')
  return { ...w, env: env() }
}

const get = (who: Person, path: string, e = env()) => call(who, 'GET', path, undefined, e)
const cards = async (who: Person, urls: string[], e = env()) => {
  const res = await call(who, 'POST', '/api/fling/cards', { urls }, e)
  expect(res.status).toBe(200)
  return flingCardsSchema.parse(await json(res)).cards
}
const listOf = async (who: Person, list: 'mine' | 'shared') =>
  flingListSchema.parse(await json(await get(who, `/api/fling/sites?list=${list}`)))
const refusal = async (res: Response) => [res.status, (await json<{ code: string }>(res)).code]
const ofFling = async (who: Person, q: string) => {
  const res = await get(who, `/api/search?q=${q}&kinds=fling.sites`)
  expect(res.status).toBe(200)
  return json<{ groups: { items: { title: string; href: string }[] }[]; unanswered: string[] }>(res)
}

const ROUTES = [
  '/api/fling/me',
  '/api/fling/sites?list=mine',
  '/api/fling/sites/plan',
  '/api/fling/thumbnail?site=plan',
  flingFrameUrl('plan', '/', 'site'),
]

describe('flings', () => {
  it('R1. lists the flings a person has created, a page at a time, with their own token', async () => {
    const { ann } = await world()
    const mine = await listOf(ann, 'mine')
    expect(mine.cursor).toBe('next')
    expect(mine.items[0]).toEqual({
      name: 'mine-tok-ann',
      url: `https://mine-tok-ann.${SITES}/`,
      review: true,
      owner: null,
      updatedAt: new Date(WHEN),
      thumbnailAt: WHEN,
    })
    const asked = vendor.calls.find(c => c.url.pathname === '/api/sites')
    expect(asked?.url.searchParams.get('limit')).toBe('30')
  })

  it('R2. lists what is shared with them, and ⌘K finds both kinds once each', async () => {
    const { ann } = await world()
    const shared = await listOf(ann, 'shared')
    expect(shared.items.map(i => [i.name, i.owner, i.review])).toEqual([
      ['both', 'Ann', false],
      ['theirs', 'Ben', false],
    ])
    vendor.reset()
    const found = await ofFling(ann, 'bo')
    expect(found.groups[0]?.items.map(i => [i.title, i.href])).toEqual([
      ['mine-tok-ann', '/flings/mine-tok-ann'],
      ['both', '/flings/both'],
      ['theirs', '/flings/theirs'],
    ])
    expect(vendor.calls.map(c => c.url.searchParams.get('q'))).toEqual(['bo', 'bo'])
  })

  it('R2. ⌘K still answers, with no flings, when Fling is down, slow or not connected', async () => {
    const { tenantId, ann, cat } = await world()
    const nothing = { groups: [], unanswered: [] }
    expect(await ofFling(cat, 'bo')).toMatchObject(nothing)
    fling.down = true
    expect(await ofFling(ann, 'bo')).toMatchObject(nothing)
    fling.down = false
    let answerNow = () => {}
    fling.slow = new Promise(done => {
      answerNow = done
    })
    const started = Date.now()
    expect(await ofFling(ann, 'bo')).toMatchObject(nothing)
    expect(Date.now() - started).toBeLessThan(2_000)
    // It was given up, not left running: an answer that comes now is no use of the connection.
    answerNow()
    await new Promise(done => setTimeout(done, 100))
    const { integrationConnections } = allTables(db)
    const used = await db
      .select({ at: integrationConnections.lastUsedAt })
      .from(integrationConnections)
      .where(eq(integrationConnections.tenantId, tenantId))
    expect(used).toEqual([{ at: null }, { at: null }])
  })

  it('R3. gives two readers of one address different cards, each asked with their own token', async () => {
    const { ann, ben } = await world()
    const urls = [`https://ann.${SITES}/`, `https://ben.${SITES}/`]
    expect((await cards(ann, urls)).map(c => c?.name ?? null)).toEqual(['secret-tok-ann', null])
    expect(vendor.calls.map(token)).toEqual(['tok-ann'])
    vendor.reset()
    const theirs = await cards(ben, urls)
    expect(theirs.map(c => c?.name ?? null)).toEqual([null, 'secret-tok-ben'])
    expect(theirs[1]).toMatchObject({ title: null, reviewUrl: null, thumbnailAt: null })
    expect(vendor.calls.map(token)).toEqual(['tok-ben'])
  })

  it('R3. asks one fling by its address, and answers 404 for one they may not open', async () => {
    const { ann } = await world()
    const res = await get(ann, '/api/fling/sites/ann')
    expect(await json(res)).toMatchObject({ url: `${ADDRESS}/sites/ann` })
    expect((await get(ann, '/api/fling/sites/plan')).status).toBe(404)
  })

  it('R3. passes on a small PNG alone, kept by that browser alone', async () => {
    const { ann } = await world()
    const res = await get(ann, `/api/fling/thumbnail?site=plan&at=${WHEN}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG)
    const bare = await get(ann, '/api/fling/thumbnail?site=plan')
    expect(bare.headers.get('cache-control')).toBe('private, max-age=300')
    fling.picture = { type: 'image/svg+xml', bytes: PNG }
    expect((await get(ann, '/api/fling/thumbnail?site=plan')).status).toBe(404)
    fling.picture = { type: 'image/png', bytes: new Uint8Array(300 * 1024 + 1) }
    expect((await get(ann, '/api/fling/thumbnail?site=plan')).status).toBe(404)
  })

  it('R4. serves a Fling area its two lists, and says what that Fling can do', async () => {
    const { ann } = await world()
    const me = async () => flingStatusSchema.parse(await json(await get(ann, '/api/fling/me')))
    expect(await me()).toEqual({
      state: 'connected',
      address: ADDRESS,
      sitesDomain: SITES,
      can: { list: true, open: true, updates: true },
    })
    // An older Fling says nothing of these.
    fling.capabilities = { webhooks: true }
    expect((await me()).can).toEqual({ list: false, open: false, updates: false })
    fling.down = true
    expect(await me()).toMatchObject({ state: 'connected', sitesDomain: null })
  })

  it('R6. needs each person to connect once: 409 until then (integrationStanding)', async () => {
    const w = await workspace()
    const me = async (who: Person) => json(await get(who, '/api/fling/me'))
    expect(await me(w.cat)).toMatchObject({ state: 'off', address: null })
    const connection = await connect(w.tenantId, w.ann, 'tok-ann')
    expect(await me(w.cat)).toEqual({
      state: 'not_connected',
      address: ADDRESS,
      sitesDomain: null,
      can: { list: false, open: false, updates: false },
    })
    for (const path of ROUTES.slice(1, -1))
      expect(await refusal(await get(w.cat, path)), path).toEqual([409, 'fling_not_connected'])
    const post = await call(w.cat, 'POST', '/api/fling/cards', { urls: [ADDRESS] }, env())
    expect(await refusal(post)).toEqual([409, 'fling_not_connected'])
    // Ann's connection is never used for Cat.
    expect(vendor.calls).toEqual([])
    const { integrationConnections } = allTables(db)
    await db
      .update(integrationConnections)
      .set({ state: 'needs_reconnect' })
      .where(eq(integrationConnections.id, connection.id))
    expect(await me(w.ann)).toMatchObject({ state: 'reconnect' })
  })

  it('finds nothing wrong with a Fling that lists fewer tools, by its settings or to a guest of it', async () => {
    const w = await world()
    const connection = await connect(w.tenantId, w.cat, 'tok-cat')
    const check = async (tools: string[]) => {
      fling.tools = tools
      const path = `/api/integrations/connections/${connection.id}/test`
      const res = await call(w.cat, 'POST', path, undefined, w.env)
      expect(res.status).toBe(200)
      return json<{ state: string; problem: { message: string } | null }>(res)
    }
    const all = flingIntegration.mcp?.tools.map(tool => tool.name) ?? []
    expect(all).toContain('fling_keep')
    // Where sites are not archived by themselves there is nothing to keep.
    expect(await check(all.filter(name => name !== 'fling_keep'))).toMatchObject({
      state: 'healthy',
      problem: null,
    })
    expect(await check(['fling_whoami', 'fling_list', 'fling_comments_list'])).toMatchObject({
      state: 'healthy',
    })
    expect(await check(['fling_whoami'])).toMatchObject({
      state: 'error',
      problem: { message: 'Fling no longer offers fling_list.' },
    })
  })

  it('ends the access at Fling too when a person disconnects', async () => {
    const w = await workspace()
    const { id } = await connect(w.tenantId, w.ann, 'tok-ann')
    const res = await call(
      w.ann,
      'POST',
      `/api/integrations/connections/${id}/disconnect`,
      undefined,
      env()
    )
    expect(res.status).toBeLessThan(300)
    const told = vendor.calls.filter(one => one.url.pathname === '/oauth/revoke')
    expect(told.map(one => one.body)).toEqual(['token=tok-ann'])
    expect(await json(await get(w.ann, '/api/fling/me'))).toMatchObject({ state: 'not_connected' })
  })

  it('R7. keeps one Fling a workspace: another workspace sees nothing of it', async () => {
    await world()
    const other = await workspace()
    expect(await json(await get(other.ann, '/api/fling/me'))).toMatchObject({
      state: 'off',
      address: null,
    })
    expect(await refusal(await get(other.ann, '/api/fling/sites?list=mine'))).toEqual([
      409,
      'fling_not_connected',
    ])
    expect(await ofFling(other.ann, 'bo')).toMatchObject({ groups: [] })
    expect(vendor.calls).toEqual([])
  })

  it('refuses a guest every route, and anyone signed out', async () => {
    const { tenantId } = await world()
    const user = await createTestUser(db)
    await linkUserToTenant(db, user.id, tenantId, GUEST_ROLE as 'member')
    const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
    const guest = { id: user.id, name: user.name, headers }
    await connect(tenantId, guest, 'tok-gus')
    for (const path of ROUTES) expect((await get(guest, path)).status, path).toBe(403)
    const post = await call(guest, 'POST', '/api/fling/cards', { urls: [ADDRESS] }, env())
    expect(post.status).toBe(403)
    expect((await get(guest, '/api/search?q=bo&kinds=fling.sites')).status).toBe(403)
    expect((await get({ ...guest, headers: {} }, '/api/fling/me')).status).toBe(401)
    expect(vendor.calls).toEqual([])
  })

  it('answers 502 `fling_unavailable` when Fling does not', async () => {
    const { ann } = await world()
    fling.down = true
    for (const path of ROUTES.slice(1, -1))
      expect(await refusal(await get(ann, path)), path).toEqual([502, 'fling_unavailable'])
  })
})

describe('the frame', () => {
  const FRAME = flingFrameUrl('plan', '/a', 'review')
  const policy = (res: Response) => res.headers.get('content-security-policy') ?? ''

  it('R8. holds the fling in one sandboxed frame, on a page only Echo may frame', async () => {
    const { ann } = await world()
    const res = await get(ann, FRAME)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/html')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(policy(res)).toContain(`frame-src ${ADDRESS} https://*.${SITES};`)
    expect(policy(res)).toContain("default-src 'none'")
    expect(policy(res)).toContain("frame-ancestors 'self'")
    expect(policy(res)).not.toContain('script-src')
    const html = await res.text()
    expect(html.match(/<iframe /g)).toHaveLength(1)
    expect(html).not.toContain('<script')
    expect(html).toContain(`src="${ADDRESS}/auth/embed?t=a&#38;x=&#34;&#60;b&#62;"`)
    expect(html).toContain(
      'sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"'
    )
    expect(html).not.toContain('allow-top-navigation')
    expect(html).toContain('allow="clipboard-write; fullscreen"')
    expect(html).toContain('referrerpolicy="no-referrer"')
    const asked = vendor.calls.find(c => c.url.pathname === '/api/embed')
    expect(JSON.parse(asked?.body ?? '{}')).toEqual({ site: 'plan', path: '/a', mode: 'review' })
  })

  it('R8. says why, with no frame, when there is nothing to show', async () => {
    const { ann, cat } = await world()
    const other = await workspace()
    const said = async (who: Person, status: number, sentence: string) => {
      const res = await get(who, FRAME)
      expect(res.status).toBe(status)
      expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
      expect(policy(res)).toContain("frame-ancestors 'self'")
      const html = await res.text()
      expect(html).toContain(sentence)
      expect(html).not.toContain('<iframe')
    }
    await said(other.ann, 409, 'Connect your Fling account first.')
    await said(cat, 409, 'Connect your Fling account first.')
    // Another address than the workspace's Fling.
    fling.embed = 'https://elsewhere.example.com/auth/embed?t=a'
    await said(ann, 502, 'Fling did not answer.')
    fling.capabilities = {}
    await said(ann, 404, 'This Fling can’t show a fling here.')
    fling.down = true
    await said(ann, 502, 'Fling did not answer.')
  })

  it('leaves the app’s own policy on every other answer', async () => {
    const { ann } = await world()
    const res = await get(ann, '/api/fling/me')
    expect(policy(res)).toContain("frame-ancestors 'none'")
    expect(res.headers.get('x-frame-options')).toBe('DENY')
  })

  it('framePage takes https origins and nothing that could add to the policy', async () => {
    const { ann } = await world()
    for (const bad of [
      'com',
      "example.com 'unsafe-inline'",
      'example.com; script-src *',
      'example.com https://other.example.com',
      '*',
    ]) {
      fling.sitesDomain = bad
      const res = await get(ann, FRAME)
      expect(res.status, bad).toBe(502)
      expect(policy(res), bad).toContain('frame-src https://fling.invalid;')
      expect(policy(res), bad).not.toMatch(/script-src|other\.example/)
      expect(await res.text(), bad).not.toContain('<iframe')
    }
  })
})
