// @vitest-isolate
// Loads pino's browser build (the Worker's) in place of Node's, so it needs its own registry.
/**
 * Nothing anybody says, asks, searches for, names or uploads reaches houston. The app is used as a
 * person uses it, through the Worker's own entry points, with a mark in every word typed and in
 * every name; content capture is on and the log level is the lowest, so this is the most Echo could
 * send. Then the mark is looked for in every byte posted.
 */
import type { WorkflowStep } from 'cloudflare:workers'
import { allTables } from '@rocketflare/kit-sdk/db'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createExecutionContext,
  createFakeWorkflowStep,
  type createTestEnv,
  directUpload,
  json,
  type PlatformChatTurn,
  request,
  scriptPlatformChat,
  setupTestDatabase,
  stubs,
  waitOnExecutionContext,
} from '@rocketflare/kit-testkit/integration'
import { channelSchema } from '@rocketflare/shared/channels/index'
import { messageFileSchema } from '@rocketflare/shared/files/index'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '@/config'
import { houstonFor } from '@/observability/houston'
import worker, { AgentRunWorkflow } from '@/worker'
import {
  attrs,
  fakeFetch,
  houstonEnv,
  logsPosted,
  metricsPosted,
  posts,
  spansPosted,
} from '../houston-posts'
import { conversation, type Person } from '../messaging/api/conversation'

vi.mock('pino', async () => {
  // @ts-expect-error pino ships no types for its browser build
  const browser = (await import('pino/browser.js')) as { default: unknown }
  return { default: browser.default }
})

const MARK = 'zqsaid'
const db = setupTestDatabase()
const { workspace, call, send } = conversation(db)

type Env = ReturnType<typeof createTestEnv>
let env: Env
const secrets: string[] = []
/** What each step answered, so a step that quietly did nothing is seen. */
const answered: Record<string, number> = {}

async function pushSecret() {
  const usage: KeyUsage[] = ['sign']
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, usage)
  const jwk = await crypto.subtle.exportKey('jwk', (pair as CryptoKeyPair).privateKey)
  return Buffer.from(JSON.stringify(jwk)).toString('base64url')
}

async function browserKeys() {
  const curve = { name: 'ECDH', namedCurve: 'P-256' }
  const pair = (await crypto.subtle.generateKey(curve, false, ['deriveBits'])) as CryptoKeyPair
  const point = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer
  const auth = crypto.getRandomValues(new Uint8Array(16))
  return {
    p256dh: Buffer.from(point).toString('base64url'),
    auth: Buffer.from(auth).toString('base64url'),
  }
}

/** Everything queued, and what that queues, through the Worker's own consumer. */
async function drainQueue() {
  for (let round = 0; round < 5; round++) {
    const queue = stubs(env).queue
    const messages = queue.messages.splice(0).map(({ body }) => ({
      id: crypto.randomUUID().replaceAll('-', ''),
      timestamp: new Date(),
      body,
      attempts: 1,
      ack() {},
      retry() {},
    }))
    if (messages.length === 0) return
    const ctx = createExecutionContext()
    const batch = { queue: 'echo-jobs', messages, ackAll() {}, retryAll() {} }
    await worker.queue(batch as unknown as MessageBatch, env, ctx)
    await waitOnExecutionContext(ctx)
  }
}

/** Each run of the workspace's not yet taken up, through the Worker's own Workflow. */
async function runEcho(tenantId: string, script: PlatformChatTurn[]) {
  scriptPlatformChat(env, script)
  const { agentRuns } = allTables(db)
  const queued = and(eq(agentRuns.tenantId, tenantId), eq(agentRuns.status, 'queued'))
  const runs = await db.select().from(agentRuns).where(queued)
  for (const { id: runId } of runs) {
    await new AgentRunWorkflow(createExecutionContext(), env).run(
      {
        payload: { runId, tenantId },
        timestamp: new Date(),
        instanceId: runId,
        workflowName: 'echo-agent-run',
      },
      createFakeWorkflowStep().step as unknown as WorkflowStep
    )
  }
  await drainQueue()
  return runs.length
}

const uses = (name: string, input: object): PlatformChatTurn => ({ toolCalls: [{ name, input }] })
const answer = uses('submit_answer', { found: true, text: `${MARK} on Friday`, sourceIds: [] })

/** People whose names and addresses are marked too. */
async function named(...people: Person[]) {
  for (const [i, { id }] of people.entries()) {
    const email = `${MARK}${i}-${id}@example.com`
    await db
      .update(users)
      .set({ name: `${MARK} Person ${i}`, email })
      .where(eq(users.id, id))
  }
}

beforeAll(async () => {
  vi.stubGlobal('fetch', fakeFetch)
  for (const level of ['error', 'warn', 'info', 'debug', 'log', 'trace'] as const) {
    vi.spyOn(console, level).mockImplementation(() => {})
  }
  env = houstonEnv({
    LOG_LEVEL: 'trace',
    OBSERVABILITY_CAPTURE_CONTENT: 'true',
    WEB_PUSH_PRIVATE_KEY: await pushSecret(),
  })
  const w = await workspace()
  await named(w.ann, w.ben, w.cat)
  secrets.push(...[w.ann, w.ben].flatMap(p => Object.values(p.headers)))
  const as = async (step: string, res: Response | Promise<Response>) => {
    answered[step] = (await res).status
    return res
  }

  // Ben is to be notified, at an address of his browser's push service.
  const endpoint = `https://fcm.googleapis.com/fcm/send/${MARK}-${crypto.randomUUID()}`
  const device = { endpoint, keys: await browserKeys() }
  secrets.push(device.keys.p256dh, device.keys.auth)
  await as('device', call(w.ben, 'POST', '/api/messaging/notifications/devices', device, env))

  const made = await as(
    'channel',
    call(
      w.ann,
      'POST',
      '/api/messaging/channels',
      { kind: 'private', name: `${MARK}-plans`, userIds: [w.ben.id] },
      env
    )
  )
  const room = channelSchema.parse(await json(made)).id

  const uploaded = await as(
    'upload',
    directUpload(
      env,
      w.ann.headers,
      'messaging.file',
      { bytes: `${MARK} inside`, name: `${MARK}.txt`, type: 'text/plain' },
      { channelId: room, name: `${MARK}.txt` }
    )
  )
  const file = messageFileSchema.parse(await json(uploaded))
  await as(
    'message',
    call(
      w.ann,
      'POST',
      `/api/messaging/channels/${room}/messages`,
      { clientId: crypto.randomUUID(), body: `<@${w.ben.id}> ${MARK} at noon`, fileIds: [file.id] },
      env
    )
  )
  await drainQueue()
  await as('search', call(w.ann, 'GET', `/api/global-search?q=${MARK}%20noon`, undefined, env))

  // @echo, whose model searches, makes up a tool, sends one the wrong input, and answers.
  await send(w.ann, room, `<@echo> when is ${MARK}?`, undefined, env)
  await drainQueue()
  answered.runs = await runEcho(w.tenantId, [
    {
      toolCalls: [
        { name: 'search_messages', input: { query: MARK } },
        { name: `${MARK}_tool`, input: { [MARK]: MARK } },
        { name: 'search_messages', input: { query: { [MARK]: MARK } } },
      ],
    },
    answer,
  ])

  // Ask Echo, whose model fails with the question in its error.
  const mine = await call(w.ann, 'POST', '/api/messaging/direct-messages/echo', undefined, env)
  const echo = channelSchema.parse(await json(mine)).id
  await send(w.ann, echo, `Where is ${MARK}?`, undefined, env)
  await drainQueue()
  const { ai } = stubs(env)
  if (!ai) throw new Error('this env has no AI binding')
  const respond = ai.respond
  ai.respond = async () => {
    throw new Error(`the model refused: ${MARK}\n    at ${MARK} (${MARK}.ts:1:1)`)
  }
  answered.failedRuns = await runEcho(w.tenantId, [answer])
  ai.respond = respond

  // Requests that fail: refused, not found, and a throw with what was said in it.
  await as(
    'refused',
    call(w.ann, 'POST', '/api/messaging/channels', { kind: MARK, name: MARK, [MARK]: MARK }, env)
  )
  await as('taken', call(w.ann, 'GET', `/api/${MARK}/${MARK}?${MARK}=${MARK}`, undefined, env))
  await as('invite', request(`/api/invite/${MARK}`, {}, { env }))
  await as('magic', request(`/auth/magic-link/verify?token=${MARK}`, {}, { env }))
  await as('oauth', request(`/auth/google/callback?code=${MARK}&state=${MARK}`, {}, { env }))
  const bucket = stubs(env).files
  const get = bucket.get
  bucket.get = () => {
    throw Object.assign(new Error(`cannot read ${MARK}.txt\n    at ${MARK} (${MARK}.ts:1:1)`), {
      detail: MARK,
      cause: new Error(MARK),
    })
  }
  await as('broken', call(w.ann, 'GET', `/api/files/${file.id}`, undefined, env))
  bucket.get = get
  await drainQueue()
  // The metrics otherwise wait for the next export, ten seconds on.
  await houstonFor(loadConfig(env)).flush()
})
afterAll(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('what houston is sent while people talk', () => {
  it('everything was really done', () => {
    expect(answered).toMatchObject({
      device: 204,
      channel: 201,
      upload: 201,
      message: 201,
      search: 200,
      runs: 1,
      failedRuns: 1,
      refused: 400,
      taken: 404,
      broken: 500,
    })
  })

  it('it was all recorded: requests, SQL, jobs, model calls, tools, errors, logs and metrics', () => {
    const names = new Set(spansPosted().map(s => s.name))
    for (const name of [
      'POST /api/messaging/channels/:id/messages',
      'GET /api/global-search',
      'GET /api/files/:id',
      'INSERT messaging_messages',
      'process echo-jobs',
      'step claim',
      'execute_tool search_messages',
      'execute_tool other',
    ]) {
      expect(names, name).toContain(name)
    }
    expect([...names].some(name => name.startsWith('chat '))).toBe(true)
    const lines = logsPosted().map(l => l.body.stringValue)
    expect(lines).toContain('POST /api/messaging/channels/:id/messages 201')
    expect(lines).toContain('jobs: done messaging.push-message')
    expect(lines).not.toContain('queue: processing jobs batch')
    expect(lines).toContain('Unhandled error')
    expect(metricsPosted()).toContain('gen_ai.client.token.usage')
    const failed = logsPosted().find(l => l.body.stringValue === 'Unhandled error')
    expect(attrs(failed?.attributes)['exception.type']).toBe('Error')
  })

  it('each question to Echo is one whole trace, which starts with the agent', () => {
    const spans = spansPosted()
    const tops = spans.filter(s => s.name.startsWith('invoke_agent '))
    expect(tops).toHaveLength(2)
    for (const top of tops) {
      expect(top.parentSpanId).toBeUndefined()
      const run = spans.filter(s => s.traceId === top.traceId)
      const ids = new Set(run.map(s => s.spanId))
      expect(ids.size).toBe(run.length)
      expect(run.filter(s => s.parentSpanId && !ids.has(s.parentSpanId))).toEqual([])
      expect(run.filter(s => !s.parentSpanId)).toEqual([top])
      // The second question's AI fails before its model is called.
      const failed = top.status.code === 2
      expect(run.some(s => s.name.startsWith('chat '))).toBe(!failed)
    }
    expect(tops.map(s => s.status.code === 2)).toEqual([false, true])
  })

  it('none of it holds a word anybody typed, a name, an address or a credential', () => {
    const sent = posts.map(p => p.raw).join('\n')
    const at = sent.toLowerCase().indexOf(MARK)
    expect(at < 0 ? '' : sent.slice(Math.max(0, at - 200), at + 100)).toBe('')
    for (const secret of secrets) {
      expect(sent).not.toContain(secret.split('=').at(-1))
    }
    expect(sent).not.toContain('fcm.googleapis.com')
    expect(sent).not.toContain('@example.com')
  })
})
