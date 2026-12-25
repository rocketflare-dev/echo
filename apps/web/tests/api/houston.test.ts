// @vitest-isolate
// Loads pino's browser build (the Worker's) in place of Node's, so it needs its own registry.
/**
 * houston through the real app and the Worker's own entry points: with an endpoint and a key each
 * request, statement, cron tick, queue batch, relayed message and Workflow step is a span, and the
 * log lines come with them; without the key nothing is posted. What may be in them is held by
 * `tests/config/houston-filter.test.ts` and `tests/api/houston-content.test.ts`.
 */
import type { WorkflowStep } from 'cloudflare:workers'
import type { AgentRunParams } from '@rocketflare/kit-platform-cloudflare/agent-run'
import {
  DISPATCH_HOST,
  DISPATCH_PATH,
  DISPATCH_SECRET_HEADER,
} from '@rocketflare/kit-platform-cloudflare/dispatch'
import {
  createExecutionContext,
  createFakeWorkflowStep,
  createTestEnv,
  createTestSession,
  createTestTenantWithUser,
  request,
  sessionCookieHeader,
  setupTestDatabase,
  waitOnExecutionContext,
} from '@rocketflare/kit-testkit/integration'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '@/config'
import { dbInstrumentationFor, houstonFor, telemetryFor, tracedSelf } from '@/observability/houston'
import worker, { AgentRunWorkflow } from '@/worker'
import {
  attrs,
  fakeFetch,
  HOUSTON,
  houston,
  houstonEnv,
  logsPosted,
  metricsPosted,
  posts,
  resourcesPosted,
  spansPosted,
} from '../houston-posts'

vi.mock('pino', async () => {
  // @ts-expect-error pino ships no types for its browser build
  const browser = (await import('pino/browser.js')) as { default: unknown }
  return { default: browser.default }
})

const db = setupTestDatabase()

beforeEach(() => {
  posts.length = 0
  houston.failing = false
  vi.stubGlobal('fetch', fakeFetch)
  for (const level of ['error', 'warn', 'info', 'debug', 'log'] as const) {
    vi.spyOn(console, level).mockImplementation(() => {})
  }
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function signedIn() {
  const { user, tenant } = await createTestTenantWithUser(db)
  const token = await createTestSession(db, user.id, tenant.id)
  return { user, tenant, headers: sessionCookieHeader(token) }
}

describe('requests', () => {
  // First in the file: hono-pino keeps the logger of the first request it meets, whatever the env.
  it('posts the log line of a request, in its span, by its route and never its path', async () => {
    const { headers } = await signedIn()
    const env = houstonEnv({ LOG_LEVEL: 'info' })
    await request('/api/me', { headers }, { env })
    const server = spansPosted().find(s => s.kind === 2)
    const said = (body: string) => logsPosted().find(l => l.body.stringValue === body)
    const line = said('GET /api/me 200')
    expect(line).toMatchObject({
      traceId: server?.traceId,
      spanId: server?.spanId,
      severityText: 'INFO',
    })
    expect(attrs(line?.attributes)).toMatchObject({
      'http.request.method': 'GET',
      'http.route': '/api/me',
      'http.response.status_code': '200',
    })

    const id = crypto.randomUUID()
    await request(`/api/messaging/channels/${id}?q=typed-words`, { headers }, { env })
    await request('/api/typed-words', { headers }, { env })
    await request('/api/me', {}, { env })
    // Refused is a warning, and not in the error's own words.
    expect(said('GET /api/messaging/channels/:id 404')?.severityText).toBe('WARN')
    expect(said('GET /api/me 401')?.severityText).toBe('WARN')
    const sent = posts.map(p => p.raw).join()
    expect(sent).not.toContain('typed-words')
    expect(sent).not.toContain(id)
  })

  it('posts one SERVER span with the route, status, request id and the Worker resource', async () => {
    const res = await request('/api/health', {}, { env: houstonEnv() })
    expect(res.status).toBe(200)
    const [span] = spansPosted()
    expect(span).toMatchObject({ name: 'GET /api/health', kind: 2 })
    expect(attrs(span?.attributes)).toMatchObject({
      'http.request.method': 'GET',
      'http.route': '/api/health',
      'http.response.status_code': '200',
      'http.request.id': res.headers.get('x-request-id'),
    })
    expect(resourcesPosted()[0]).toMatchObject({
      'service.name': 'echo',
      'deployment.environment.name': 'development',
    })
    expect(posts[0]?.headers.get('authorization')).toBe('Bearer hs_test')
    expect(metricsPosted()).toContain('http.server.request.duration')
  })

  it('every statement is a CLIENT span in the request’s trace, with placeholders for values', async () => {
    const { user, tenant, headers } = await signedIn()
    await request('/api/me', { headers }, { env: houstonEnv() })
    const server = spansPosted().find(s => s.kind === 2)
    expect(attrs(server?.attributes)['rocketflare.tenant_id']).toBe(tenant.id)
    const statements = spansPosted().filter(s => s.kind === 3)
    expect(statements.length).toBeGreaterThan(0)
    for (const statement of statements) expect(statement.traceId).toBe(server?.traceId)
    const texts = statements.map(s => String(attrs(s.attributes)['db.query.text']))
    expect(texts.join()).toContain('$1')
    expect(texts.join()).not.toContain(user.id)
    expect(metricsPosted()).toContain('db.client.operation.duration')
  })

  it('a failed statement is an ERROR span under the request’s, named by its type alone', async () => {
    const env = houstonEnv({
      DATABASE_DRIVER: 'postgres',
      DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/unreachable',
      HYPERDRIVE: undefined,
    })
    expect((await request('/api/ready', {}, { env })).status).toBe(503)
    const server = spansPosted().find(s => s.kind === 2)
    expect(server?.status).toEqual({ code: 2, message: 'HTTP 503' })
    const statement = spansPosted().find(s => s.kind === 3)
    expect(statement).toMatchObject({ parentSpanId: server?.spanId, status: { code: 2 } })
    expect(JSON.stringify(posts)).not.toContain('127.0.0.1')
  })

  it('HOUSTON_DB_QUERY_TEXT=false drops the SQL text, HOUSTON_METRICS=false the metrics', async () => {
    const { headers } = await signedIn()
    const env = houstonEnv({ HOUSTON_DB_QUERY_TEXT: 'false', HOUSTON_METRICS: 'false' })
    await request('/api/me', { headers }, { env })
    const [statement] = spansPosted().filter(s => s.kind === 3)
    expect(attrs(statement?.attributes)['db.operation.name']).toBeDefined()
    expect(attrs(statement?.attributes)['db.query.text']).toBeUndefined()
    expect(metricsPosted()).toEqual([])
  })

  it('houston being down changes nothing for the caller', async () => {
    houston.failing = true
    const res = await request('/api/health', {}, { env: houstonEnv() })
    expect(res.status).toBe(200)
    expect(posts.length).toBeGreaterThan(0)
  })
})

describe('off', () => {
  it.each([
    ['without the key', { HOUSTON_OTLP_ENDPOINT: HOUSTON }],
    [
      'with HOUSTON_ENABLED=false',
      { HOUSTON_OTLP_ENDPOINT: HOUSTON, HOUSTON_API_KEY: 'hs_test', HOUSTON_ENABLED: 'false' },
    ],
  ])('%s nothing is posted and nothing is wrapped', async (_when, vars) => {
    const { headers } = await signedIn()
    const env = createTestEnv(vars as Parameters<typeof createTestEnv>[0])
    expect((await request('/api/me', { headers }, { env })).status).toBe(200)
    expect((await request('/api/nope', {}, { env })).status).toBe(404)
    expect(posts).toHaveLength(0)
    const cfg = loadConfig(env)
    expect(houstonFor(cfg).enabled).toBe(false)
    expect(telemetryFor(cfg)).toBeNull()
    expect(dbInstrumentationFor(cfg)).toBeUndefined()
    const bindings = { SELF: {} as Fetcher }
    expect(tracedSelf(bindings, cfg)).toBe(bindings)
  })
})

describe('work outside a request', () => {
  const traceId = '4bf92f3577b34da6a3ce929d0e0e4736'
  const parentSpanId = '00f067aa0ba902b7'
  const traceparent = `00-${traceId}-${parentSpanId}-01`

  it('a cron tick is one span', async () => {
    const ctx = createExecutionContext()
    const tick = { cron: '59 23 31 12 *', scheduledTime: Date.now(), noRetry() {} }
    await worker.scheduled(tick, houstonEnv(), ctx)
    await waitOnExecutionContext(ctx)
    const span = spansPosted().find(s => s.name === 'cron 59 23 31 12 *')
    expect(attrs(span?.attributes)).toMatchObject({ 'faas.trigger': 'timer' })
  })

  it('a queue batch is one CONSUMER span', async () => {
    const ctx = createExecutionContext()
    const batch = { queue: 'some-other-queue', messages: [], ackAll() {}, retryAll() {} }
    await worker.queue(batch as unknown as MessageBatch, houstonEnv(), ctx)
    await waitOnExecutionContext(ctx)
    expect(spansPosted().find(s => s.name === 'process some-other-queue')?.kind).toBe(5)
  })

  it('a relayed message continues the trace of the span that relayed it', async () => {
    const secret = 'notasecret-dispatch-0000000000000000'
    const ctx = createExecutionContext()
    const res = await worker.fetch(
      new Request(`https://${DISPATCH_HOST}${DISPATCH_PATH}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [DISPATCH_SECRET_HEADER]: secret,
          traceparent,
        },
        body: JSON.stringify({ kind: 'cron', cron: '59 23 31 12 *', scheduledTime: Date.now() }),
      }),
      houstonEnv({ INTERNAL_DISPATCH_SECRET: secret }),
      ctx
    )
    await waitOnExecutionContext(ctx)
    expect(res.status).toBe(200)
    expect(spansPosted().find(s => s.kind === 2)).toMatchObject({ traceId, parentSpanId })
  })

  it('the relay’s calls carry the active span’s traceparent, and keep their own headers', async () => {
    const cfg = loadConfig(houstonEnv())
    const sent: Headers[] = []
    const self = {
      fetch: async (_input: unknown, init?: RequestInit) => {
        sent.push(new Headers(init?.headers))
        return new Response(null)
      },
    } as unknown as Fetcher
    const { SELF } = tracedSelf({ SELF: self }, cfg)
    let active = ''
    await houstonFor(cfg).run(() =>
      houstonFor(cfg).span('process jobs', async span => {
        active = `00-${span.traceId}-${span.spanId}-01`
        await SELF.fetch('https://dispatch.internal/', { headers: { 'x-kept': 'yes' } })
      })
    )
    expect(sent[0]?.get('traceparent')).toBe(active)
    expect(sent[0]?.get('x-kept')).toBe('yes')
  })

  it('a Workflow step is a span in the run’s own trace, with its SQL under it', async () => {
    const workflow = new AgentRunWorkflow(createExecutionContext(), houstonEnv())
    const runId = crypto.randomUUID()
    const outcome = await workflow.run(
      {
        payload: { runId, tenantId: crypto.randomUUID() } as AgentRunParams,
        timestamp: new Date(),
        instanceId: runId,
        workflowName: 'echo-agent-run',
      },
      createFakeWorkflowStep().step as unknown as WorkflowStep
    )
    expect(outcome.status).toBe('skipped')
    const claim = spansPosted().find(s => s.name === 'step claim')
    const run = runId.replaceAll('-', '')
    expect(claim).toMatchObject({ traceId: run, parentSpanId: run.slice(0, 16) })
    const statements = spansPosted().filter(s => s.kind === 3)
    expect(statements.length).toBeGreaterThan(0)
    for (const statement of statements) expect(statement.traceId).toBe(run)
  })
})
