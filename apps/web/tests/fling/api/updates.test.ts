/** A fling's updates in a channel, against a stand-in for Fling's MCP server. */
import { allTables } from '@rocketflare/kit-sdk/db'
import { createTestEnv, request, setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import { connectAs, fakeVendor, type VendorCall } from '@rocketflare/kit-testkit/integrations'
import { type FlingUpdates, flingUpdatesSchema } from '@rocketflare/shared/fling/index'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flingIntegration } from '@/fling/server/integration'
import { messagingApps } from '@/messaging/db/schema'
import { conversation, type Person } from '../../messaging/api/conversation'

const db = setupTestDatabase()
const t = conversation(db)
const FLING = 'https://fling.example.com'

interface Hook {
  id: string
  url: string
  events: string[]
  active: boolean
}

/** Fling: who owns `my-site`, its webhooks, what it was asked and as whom. */
const site = {
  owners: new Set<string>(),
  hooks: [] as Hook[],
  asked: [] as { tool: string; token: string }[],
  full: false,
}

const vendor = fakeVendor({
  hosts: ['fling.example.com'],
  routes: {
    'POST /mcp': ({ body, headers }: VendorCall) => {
      const { id, method, params } = JSON.parse(body ?? '{}')
      const answer = (result: object) => ({ jsonrpc: '2.0', id, result })
      if (method === 'tools/list')
        return answer({
          resultType: 'complete',
          tools: ['fling_webhooks', 'fling_webhook_add', 'fling_webhook_remove'].map(name => ({
            name,
            title: null,
            description: name,
            inputSchema: { type: 'object' },
          })),
        })
      if (method !== 'tools/call')
        return answer({
          resultType: 'complete',
          supportedVersions: ['2026-07-28'],
          capabilities: {},
        })
      const token = headers.get('authorization')?.replace('Bearer ', '') ?? ''
      const tool = params.name as string
      const args = params.arguments
      site.asked.push({ tool, token })
      const done = (structuredContent: object) =>
        answer({ resultType: 'complete', content: [], structuredContent })
      const refused = (text: string) =>
        answer({ resultType: 'complete', content: [{ type: 'text', text }], isError: true })
      if (!site.owners.has(token)) return refused('Only its owners can do that')
      if (tool === 'fling_webhooks') return done({ name: args.name, webhooks: site.hooks })
      if (tool === 'fling_webhook_remove') {
        site.hooks = site.hooks.filter(hook => hook.id !== args.id)
        return done({ name: args.name, id: args.id })
      }
      if (site.full) return refused('A site has at most 5 webhooks: remove one first')
      const hook = {
        id: crypto.randomUUID(),
        url: args.url,
        events: args.events,
        active: true,
      }
      site.hooks.push(hook)
      return done(hook)
    },
  },
})

const env = () =>
  createTestEnv({
    FEATURES_ENABLED: 'integrations',
    OAUTH_ENCRYPTION_KEY: 'testkit-integrations-key-0123456789-abcdefghijklmnopqrstuvwxyz',
  })

beforeEach(() => {
  site.owners = new Set()
  site.hooks = []
  site.asked = []
  site.full = false
  vi.stubGlobal('fetch', vendor.fetch)
})
afterEach(() => vi.unstubAllGlobals())

const allowMcp = async (tenantId: string) =>
  db
    .insert(allTables(db).integrationOrgSettings)
    .values({ tenantId, mcpServers: 'any' })
    .onConflictDoNothing()

/** Their own Fling connected, its token their id. */
async function connect(tenantId: string, person: Person, owner = true) {
  await connectAs(
    db,
    { id: tenantId },
    { id: person.id },
    flingIntegration,
    { access: person.id },
    { baseUrl: FLING }
  )
  if (owner) site.owners.add(person.id)
  await allowMcp(tenantId)
}

async function call(who: Person, method: string, path = '', body?: object) {
  const res = await request(
    `/api/fling/sites/my-site/updates${path}`,
    {
      method,
      headers: { ...who.headers, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    },
    { env: env() }
  )
  const text = await res.text()
  // No key and no webhook's address in any answer.
  expect(text).not.toMatch(/echoapp_|apps\/fling/)
  return { status: res.status, text }
}

const read = (text: string): FlingUpdates => flingUpdatesSchema.parse(JSON.parse(text))
const apps = (tenantId: string) =>
  db.select().from(messagingApps).where(eq(messagingApps.tenantId, tenantId))

async function setUp() {
  const w = await t.workspace()
  const open = await t.channel(w.tenantId, 'public', [w.ann, w.owner], w.owner)
  await connect(w.tenantId, w.owner)
  return { ...w, open }
}
const comments = (channelId: string) => ({ channelId, events: ['publishes', 'comments'] })

describe('R5: a fling’s updates in a channel', () => {
  it('R5: an owner adds them, sees them, and takes them out, Fling’s webhook with them', async () => {
    const w = await setUp()
    const added = await call(w.owner, 'POST', '', comments(w.open))
    expect(added.status).toBe(201)
    const [item] = read(added.text).items
    expect(item).toMatchObject({
      channels: [{ id: w.open }],
      events: ['publishes', 'comments'],
      canRemove: true,
      stopped: false,
    })
    expect(site.hooks.map(hook => hook.events)).toEqual([
      ['version.live', 'comment.created', 'comment.resolved'],
    ])
    expect((await apps(w.tenantId)).map(app => app.name)).toEqual(['Fling: my-site'])

    // Fling's own address for it posts.
    const hook = new URL(site.hooks[0]?.url ?? '')
    const posted = await request(
      `${hook.pathname}${hook.search}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'webhook.test' }),
      },
      { env: env() }
    )
    expect(posted.status).toBe(200)

    ;(site.hooks[0] as Hook).active = false
    expect(read((await call(w.owner, 'GET')).text).items[0]?.stopped).toBe(true)

    const removed = await call(w.owner, 'DELETE', `/${item?.appId}`)
    expect(read(removed.text)).toEqual({ canAdd: true, items: [] })
    expect(site.hooks).toEqual([])
    expect((await apps(w.tenantId))[0]?.revokedAt).not.toBeNull()
  })

  it('R5: a webhook gone from Fling still has its app revoked', async () => {
    const w = await setUp()
    const [item] = read((await call(w.owner, 'POST', '', comments(w.open))).text).items
    site.hooks = []
    expect((await call(w.owner, 'DELETE', `/${item?.appId}`)).status).toBe(200)
    expect((await apps(w.tenantId))[0]?.revokedAt).not.toBeNull()
  })

  it('R5: a webhook Fling refuses leaves no app, and a full fling says so', async () => {
    const w = await setUp()
    site.full = true
    const res = await call(w.owner, 'POST', '', comments(w.open))
    expect(res.status).toBe(409)
    expect(JSON.parse(res.text).code).toBe('fling_webhooks_full')
    expect((await apps(w.tenantId)).filter(app => !app.revokedAt)).toEqual([])
  })

  it('R5: each person asks Fling as themselves, and only an owner of the fling may', async () => {
    const w = await setUp()
    await call(w.owner, 'POST', '', comments(w.open))
    expect((await call(w.ann, 'GET')).status).toBe(409)
    await connect(w.tenantId, w.ann, false)
    site.asked = []
    expect(read((await call(w.ann, 'GET')).text)).toEqual({ canAdd: false, items: [] })
    expect((await call(w.ann, 'POST', '', comments(w.open))).status).toBe(403)
    const [app] = await apps(w.tenantId)
    expect((await call(w.ann, 'DELETE', `/${app?.id}`)).status).toBe(403)
    expect(new Set(site.asked.map(one => one.token))).toEqual(new Set([w.ann.id]))
    expect(site.asked.map(one => one.tool)).not.toContain('fling_webhook_add')
    expect(site.hooks).toHaveLength(1)
  })

  it('R5: an owner of the fling who may not add apps to the channel gets 403, and nothing is added', async () => {
    const w = await setUp()
    await connect(w.tenantId, w.ann)
    const res = await call(w.ann, 'POST', '', comments(w.open))
    expect(res.status).toBe(403)
    expect(site.asked.map(one => one.tool)).not.toContain('fling_webhook_add')
    expect(await apps(w.tenantId)).toEqual([])
  })

  it('R5: who may not revoke the app leaves Fling’s webhook alone', async () => {
    const w = await setUp()
    const [item] = read((await call(w.owner, 'POST', '', comments(w.open))).text).items
    await connect(w.tenantId, w.ann)
    // She reads the channel, so sees it, and may not take it out.
    expect(read((await call(w.ann, 'GET')).text).items[0]?.canRemove).toBe(false)
    expect((await call(w.ann, 'DELETE', `/${item?.appId}`)).status).toBe(403)
    expect(site.hooks).toHaveLength(1)
  })

  it('R5: another workspace sees nothing of them and cannot remove them', async () => {
    const w = await setUp()
    const [item] = read((await call(w.owner, 'POST', '', comments(w.open))).text).items
    const other = await setUp()
    expect(read((await call(other.owner, 'GET')).text).items).toEqual([])
    expect((await call(other.owner, 'DELETE', `/${item?.appId}`)).status).toBe(404)
    expect(site.hooks).toHaveLength(1)
    expect((await apps(w.tenantId))[0]?.revokedAt).toBeNull()
  })

  it('R5: a guest gets 403', async () => {
    const w = await setUp()
    const guest = await t.person(w.tenantId, 'guest' as never)
    expect((await call(guest, 'GET')).status).toBe(403)
    expect((await call(guest, 'POST', '', comments(w.open))).status).toBe(403)
  })
})
