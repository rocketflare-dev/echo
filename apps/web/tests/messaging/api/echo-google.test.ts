/**
 * Echo changing something in Google (`docs/app/at-echo.md`, "Approval"): the installed plugin's own
 * declaration against a stand-in for Google, which asks its question before it acts. The kit proves
 * the asking; this proves that Echo shows it to the asker alone and sends their choice.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import {
  createTestEnv,
  json,
  type PlatformChatTurn,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { connectAs, fakeVendor, type VendorCall } from '@rocketflare/kit-testkit/integrations'
import { googleServer } from '@rocketflare/plugin-google/server'
import type { EchoAsk } from '@rocketflare/shared/echo-tools/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { conversation, type Person } from './conversation'
import { echoRuns, submit } from './echo-runs'

const [googleIntegration] = googleServer.integrations
const db = setupTestDatabase()
const { workspace, channel, send, thread, call, url } = conversation(db)
const { startJobs, finishRuns } = echoRuns(db)

const calendar = googleIntegration.mcp?.servers?.calendar
const CREATE_EVENT = {
  name: 'create_event',
  title: null,
  description: 'Create an event.',
  inputSchema: { type: 'object', properties: { summary: { type: 'string' } } },
  readOnlyHint: false,
  annotations: { readOnlyHint: false },
}
const STATE = 'google-keeps-this'
/** What Google was sent, and whether it asks. */
const google = { sent: [] as Record<string, unknown>[], asks: true }
const FORM = {
  message: 'Create “Catch up” and invite priya@example.com',
  requestedSchema: {
    type: 'object',
    required: ['send'],
    properties: {
      send: {
        type: 'string',
        title: 'Send invitations?',
        enum: ['ALL', 'NONE', 'DENY_ONCE'],
        enumNames: ['Send them', 'Do not send', 'Go back'],
      },
    },
  },
}
const vendor = fakeVendor({
  hosts: googleIntegration.hosts,
  routes: {
    'POST /mcp/v1': ({ body }: VendorCall) => {
      const { id, method, params } = JSON.parse(body ?? '{}')
      const answer = (result: object) => ({ jsonrpc: '2.0', id, result })
      if (method === 'tools/list')
        return answer({
          resultType: 'complete',
          tools: [CREATE_EVENT],
        })
      if (method !== 'tools/call')
        return answer({
          resultType: 'complete',
          supportedVersions: ['2026-07-28'],
          capabilities: {},
        })
      google.sent.push(params)
      if (google.asks && !params.inputResponses)
        return answer({
          resultType: 'input_required',
          inputRequests: {
            confirm: { method: 'elicitation/create', params: { mode: 'form', ...FORM } },
          },
          requestState: STATE,
        })
      return answer({ resultType: 'complete', content: [{ type: 'text', text: 'Created' }] })
    },
  },
})

const env = () =>
  createTestEnv({
    FEATURES_ENABLED: 'integrations',
    OAUTH_ENCRYPTION_KEY: 'testkit-integrations-key-0123456789-abcdefghijklmnopqrstuvwxyz',
    GOOGLE_APPS_CLIENT_ID: 'google-client',
    GOOGLE_APPS_CLIENT_SECRET: 'google-secret',
  })
const create: PlatformChatTurn = {
  toolCalls: [{ name: 'google_calendar_create_event', input: { summary: 'Catch up' } }],
}

beforeEach(() => {
  google.sent = []
  google.asks = true
  vi.stubGlobal('fetch', vendor.fetch)
})
afterEach(() => vi.unstubAllGlobals())

/** Ann asks in a public channel; each ask she is shown is given to `answers` in turn. */
async function asked(
  answers: ((ask: EchoAsk) => object)[],
  tools: Record<string, { approval: 'allow' }> = {}
) {
  const w = await workspace()
  const e = env()
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben, w.owner, w.admin], w.ann)
  const { connection } = await connectAs(
    db,
    { id: w.tenantId } as never,
    { id: w.ann.id } as never,
    googleIntegration,
    { access: 'ya29.test' }
  )
  // What signing in leaves: the permissions Google gave, and the tools it listed.
  const { integrationConnections, integrationInstallations, integrationOrgSettings } = allTables(db)
  await db.insert(integrationOrgSettings).values({ tenantId: w.tenantId, mcpServers: 'any' })
  await db
    .update(integrationConnections)
    .set({ scopes: calendar?.scopes as string[] })
    .where(eq(integrationConnections.id, connection.id))
  const listed = { tools: [CREATE_EVENT], fetchedAt: new Date().toISOString(), ttlMs: null }
  await db
    .update(integrationInstallations)
    .set({
      mcpTools: { servers: { calendar: listed } },
      policy: { allowUserConnections: true, extraScopes: [], tools },
    } as never)
    .where(eq(integrationInstallations.tenantId, w.tenantId))
  const question = await send(w.ann, open, '<@echo> book a catch up with Priya', undefined, e)
  const replyTo = async (who: Person) =>
    (await thread(who, open, question.id)).items.filter(m => m.echo).at(-1) as Message
  const asks: EchoAsk[] = []
  const statuses: number[] = []
  const answer = (who: Person, messageId: string, body: object) =>
    call(who, 'POST', url(open, `messages/${messageId}/answer`), body, e)
  await startJobs(e)
  await finishRuns(
    e,
    w.tenantId,
    [create, submit({ text: 'Done.' })],
    undefined,
    undefined,
    async () => {
      const mine = await replyTo(w.ann)
      const ask = mine.echo?.ask as EchoAsk
      asks.push(ask)
      const others = await Promise.all([w.ben, w.owner, w.admin].map(replyTo))
      expect(JSON.stringify(others)).not.toMatch(/Catch up|priya|invitations/)
      for (const who of [w.ben, w.owner, w.admin]) {
        const theirs = await answer(who, mine.id, { askId: ask.id, approve: true, choice: 'ALL' })
        expect(theirs.status).toBe(404)
      }
      const body = answers[asks.length - 1]?.(ask) ?? { approve: false }
      const bodies = Array.isArray(body) ? body : [body]
      for (const one of bodies) {
        const res = await answer(w.ann, mine.id, { askId: ask.id, ...one })
        statuses.push(res.status)
        if (res.status === 409) expect((await json<{ code: string }>(res)).code).toBe('choose_one')
      }
    }
  )
  return { asks, statuses, reply: await replyTo(w.ann) }
}

const yes = () => ({ approve: true })
const ALWAYS = { 'calendar.create_event': { approval: 'allow' as const } }

it('asks before the change, then shows Google’s question, and sends the asker’s choice once', async () => {
  const { asks, statuses, reply } = await asked([yes, () => ({ approve: true, choice: 'NONE' })])
  expect(asks).toHaveLength(2)
  expect(asks[0]?.choices).toBeUndefined()
  expect(asks[1]).toMatchObject({
    question: 'Send invitations?\nCreate “Catch up” and invite priya@example.com',
    details: [{ name: 'summary', value: 'Catch up' }],
    choices: [
      { value: 'ALL', label: 'Send them' },
      { value: 'NONE', label: 'Do not send' },
    ],
    decline: 'Go back',
  })
  expect(JSON.stringify([asks, reply])).not.toContain(STATE)
  expect(statuses).toEqual([200, 200])
  expect(google.sent).toHaveLength(2)
  expect(google.sent[1]).toMatchObject({
    requestState: STATE,
    inputResponses: { confirm: { action: 'accept', content: { send: 'NONE' } } },
  })
  expect(reply.body).toBe('Done.')
})

it('asks even where Google does not, and no means nothing is sent', async () => {
  google.asks = false
  const { asks } = await asked([() => ({ approve: false })])
  expect(asks).toHaveLength(1)
  expect(google.sent).toHaveLength(0)
})

it('leaves only Google’s question where an admin chose Always allow, and none where Google has none', async () => {
  const one = await asked([() => ({ approve: true, choice: 'ALL' })], ALWAYS)
  expect(one.asks.map(a => a.choices?.length)).toEqual([2])
  expect(google.sent).toHaveLength(2)
  google.asks = false
  const none = await asked([], ALWAYS)
  expect(none.asks).toHaveLength(0)
  expect(google.sent).toHaveLength(3)
})

it('sends nothing more when the asker says no to Google’s question', async () => {
  const { asks, reply } = await asked([yes, () => ({ approve: false })])
  expect(asks).toHaveLength(2)
  expect(google.sent).toHaveLength(1)
  expect(reply.body).toBe('Done.')
})

it('never guesses between choices for a phone app that sends none, or takes one not offered', async () => {
  const { statuses } = await asked([
    yes,
    () => [{ approve: true }, { approve: true, choice: 'MAYBE' }, { approve: true, choice: 'ALL' }],
  ])
  expect(statuses).toEqual([200, 409, 409, 200])
  expect(google.sent).toHaveLength(2)
})
