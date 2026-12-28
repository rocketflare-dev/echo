/**
 * Echo on the web (`docs/app/at-echo.md`), with the installed plugin's own tools on the workspace's key:
 * an answer from it is the channel's to read, an address of Echo's own choosing is asked about every
 * time, and what 4.x of the plugin kept for a workspace and its people still counts.
 */
import { readFileSync } from 'node:fs'
import { allTables } from '@rocketflare/kit-sdk/db'
import { sealSecret } from '@rocketflare/kit-sdk/secrets'
import {
  createTestEnv,
  type PlatformChatTurn,
  request,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { fakeVendor } from '@rocketflare/kit-testkit/integrations'
import { makeJobCtx } from '@rocketflare/kit-testkit/unit'
import { webSearchSettings } from '@rocketflare/plugin-web-knowledge/schema'
import { type EchoAsk, OWN_ADDRESS_WHY } from '@rocketflare/shared/echo-tools/index'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { messagingEchoAlways } from '@/messaging/db/schema'
import { conversation } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const { workspace, channel, send, thread, call, url } = conversation(db)
const { startJobs, finishRuns } = echoRuns(db)

const FOUND = 'https://news.example.com/a'
const vendor = fakeVendor({
  hosts: ['api.search.brave.com'],
  routes: {
    'GET /res/v1/web/search': {
      web: { results: [{ title: 'News', url: FOUND, description: 'Today' }] },
    },
  },
})
const read: string[] = []
beforeEach(() => {
  read.length = 0
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const address = String(input instanceof Request ? input.url : input)
    if (!address.includes('example.com')) return vendor.fetch(input as string, init)
    read.push(address)
    return new Response('A page', { headers: { 'content-type': 'text/plain' } })
  })
})
afterEach(() => vi.unstubAllGlobals())

const env = () =>
  createTestEnv({
    FEATURES_ENABLED: 'integrations',
    OAUTH_ENCRYPTION_KEY: 'testkit-integrations-key-0123456789-abcdefghijklmnopqrstuvwxyz',
  })
const use = (name: string, input: unknown): PlatformChatTurn => ({ toolCalls: [{ name, input }] })
const searchWeb = use('web_search', { query: 'news' })
const open = (address: string) => use('web_fetch_page', { url: address })

async function world() {
  const w = await workspace()
  const e = env()
  const channelId = await channel(w.tenantId, 'public', [w.ann, w.ben, w.owner], w.ann)
  async function ask(script: PlatformChatTurn[], approve = true) {
    const question = await send(w.ann, channelId, '<@echo> what is in the news?', undefined, e)
    const reply = async (who = w.ann) =>
      (await thread(who, channelId, question.id)).items.filter(m => m.echo).at(-1)
    const asks: EchoAsk[] = []
    await startJobs(e)
    await finishRuns(e, w.tenantId, script, undefined, undefined, async () => {
      const mine = await reply()
      const its = mine?.echo?.ask as EchoAsk
      asks.push(its)
      const path = url(channelId, `messages/${mine?.id}/answer`)
      expect((await call(w.ann, 'POST', path, { askId: its.id, approve }, e)).status).toBe(200)
    })
    return { asks, reply }
  }
  return { ...w, e, ask }
}
type World = Awaited<ReturnType<typeof world>>

const admin = (w: World, method: string, path: string, json: unknown) =>
  request(`/api/integrations/web/${path}`, { method, headers: w.admin.headers }, { env: w.e, json })

async function withKey(w: World) {
  const settings = { provider: 'brave' }
  expect((await admin(w, 'PUT', 'installation', { enabled: true, settings })).status).toBe(200)
  const given = await admin(w, 'POST', 'connections', {
    method: 'api_key',
    owner: 'org',
    fields: { apiKey: 'k1' },
  })
  expect(given.ok).toBe(true)
}

/** What a deploy runs, on what 4.x left. */
async function migrate() {
  const file = new URL(
    '../../../migrations/0099_plugin-web-knowledge-integrations.sql',
    import.meta.url
  )
  for (const statement of readFileSync(file, 'utf8').split('--> statement-breakpoint'))
    await db.execute(sql.raw(statement))
}

it('answers the whole channel from a search and a page the search found, asking nothing', async () => {
  const w = await world()
  await withKey(w)
  const { asks, reply } = await w.ask([searchWeb, open(FOUND), submit({ text: 'All quiet.' })])
  expect(asks).toEqual([])
  expect(read).toEqual([FOUND])
  for (const who of [w.ben, w.owner]) {
    const theirs = await reply(who)
    expect(theirs?.body).toBe('All quiet.')
    expect(theirs?.echo?.privateTo).toBeUndefined()
  }
})

it('asks about an address of its own choosing, with Always allow never offered', async () => {
  const w = await world()
  await withKey(w)
  const own = 'https://other.example.com/?q=what-it-read'
  const { asks } = await w.ask([open(own), submit({ text: 'Done.' })], false)
  expect(asks).toMatchObject([{ why: OWN_ADDRESS_WHY }])
  expect(asks[0]?.always).toBeUndefined()
  expect(read).toEqual([])
})

it('goes on with the key, the choices and each person’s Always allow kept before the upgrade', async () => {
  const w = await world()
  const { config } = makeJobCtx({ db, env: w.e })
  await db.insert(webSearchSettings).values({
    tenantId: w.tenantId,
    enabled: true,
    provider: 'brave',
    apiKeyEnc: await sealSecret(config, 'k-before'),
    tools: { web_search: 'allow', fetch_page: 'ask' },
  })
  const theirs = { tenantId: w.tenantId, userId: w.ann.id, service: null }
  await db.insert(messagingEchoAlways).values([
    { ...theirs, tool: 'fetch_page', serverId: '' },
    { ...theirs, tool: 'fetch_page', serverId: 'a-server-of-theirs' },
  ])
  await migrate()

  const { asks, reply } = await w.ask([searchWeb, open(FOUND), submit({ text: 'All quiet.' })])
  expect(asks).toEqual([])
  expect(read).toEqual([FOUND])
  expect((await reply(w.ben))?.body).toBe('All quiet.')
  expect(vendor.calls.at(-1)?.headers.get('x-subscription-token')).toBe('k-before')

  const kept = await db
    .select({ tool: messagingEchoAlways.tool, serverId: messagingEchoAlways.serverId })
    .from(messagingEchoAlways)
    .where(eq(messagingEchoAlways.tenantId, w.tenantId))
  expect(kept.sort((a, b) => a.serverId.localeCompare(b.serverId))).toEqual([
    { tool: 'web_fetch_page', serverId: '' },
    { tool: 'fetch_page', serverId: 'a-server-of-theirs' },
  ])
  const { integrationInstallations } = allTables(db)
  const [installed] = await db
    .select({ policy: integrationInstallations.policy })
    .from(integrationInstallations)
    .where(eq(integrationInstallations.tenantId, w.tenantId))
  expect(installed?.policy).toMatchObject({
    tools: { web_search: { approval: 'allow' }, web_fetch_page: { approval: 'ask' } },
  })
})
