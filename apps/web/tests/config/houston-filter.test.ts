/**
 * What the houston filter lets out, met with what a careless line of code might hand it: each case
 * is recorded through the real client and pino's own transmit, and read as houston would get it.
 */
import { DrizzleQueryError } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { loadConfig } from '@/config'
import { houstonFor, telemetryFor } from '@/observability/houston'
import { filterBody, filteredFetch, WITHHELD } from '@/observability/houston-filter'
import { attrs, fakeFetch, houstonEnv, logsPosted, posts, spansPosted } from '../houston-posts'

/** In everything a person typed, and in nothing the code did. */
const SAID = 'ZQSAID'

const cfg = loadConfig(houstonEnv())
const client = houstonFor(cfg)
let restore: typeof fetch

beforeEach(() => {
  posts.length = 0
  restore = globalThis.fetch
  globalThis.fetch = fakeFetch as typeof fetch
  return () => {
    globalThis.fetch = restore
  }
})

const sent = () => posts.map(p => p.raw).join('\n')

/** One log call, as pino's browser build hands it on. */
async function log(...messages: unknown[]) {
  await client.run(() =>
    telemetryFor(cfg)?.logTransmit?.send('error', {
      ts: Date.now(),
      messages,
      bindings: [{ handler: 'queue', [`${SAID}key`]: 1 }],
      level: { label: 'error', value: 50 },
    })
  )
  const [line] = logsPosted()
  return { body: line?.body.stringValue, ...attrs(line?.attributes) } as Record<string, unknown>
}

/** A unique violation as the driver throws it: Postgres quotes the row in `detail`. */
const postgres = () =>
  Object.assign(new Error(`duplicate key: ${SAID}`), {
    name: 'PostgresError',
    code: '23505',
    detail: `Key (name)=(${SAID}) already exists.`,
  })

describe('log lines', () => {
  it('a message written in the source leaves with its listed fields', async () => {
    const runId = crypto.randomUUID()
    expect(await log({ runId, attempt: 2, note: SAID }, 'agent-run: failed')).toEqual({
      body: 'agent-run: failed',
      handler: 'queue',
      runId,
      attempt: '2',
    })
    expect(sent()).not.toContain(SAID)
  })

  it('a message made at run time is withheld, a template’s and a formatted one’s too', async () => {
    expect((await log(`sent ${SAID}`)).body).toBe(WITHHELD)
    await log({ msg: SAID })
    await log('agent-run: failed %s', SAID)
    await log('agent-run: failed', SAID)
    expect(sent()).not.toContain(SAID)
  })

  it('a listed field leaves only in the shape listed for it', async () => {
    const line = await log({
      runId: SAID,
      requestId: `${SAID} ${crypto.randomUUID()}`,
      status: `${SAID} is out`,
      attempts: SAID,
      code: `${SAID}-1a2b3c4d5e6f7a8b9c`,
      model: `${SAID}@example.com`,
      'http.route': `/search?q=${SAID}`,
      cron: `1 ${SAID} lunch at noon`,
      tool: SAID,
      req: { method: 'GET', url: `/api/invite/${SAID}`, headers: { cookie: SAID } },
    })
    expect(line).toEqual({
      body: WITHHELD,
      handler: 'queue',
      'req.method': 'GET',
      tool: 'other',
    })
  })
})

describe('errors', () => {
  it('leaves as its type, code and places in the code, never its message', async () => {
    const err = Object.assign(new TypeError(`no channel ${SAID}`), { code: 'not_found' })
    const line = await log({ err }, 'Unhandled error')
    expect(line).toMatchObject({
      body: 'Unhandled error',
      'error.code': 'not_found',
      'exception.message': WITHHELD,
    })
    expect(line['exception.stacktrace']).toMatch(/^ {4}at .*\(houston-filter\.test\.ts:\d+:\d+\)/)
    expect(sent()).not.toContain(SAID)
  })

  it('a failed query keeps its SQLSTATE and loses its values, and its stack with them', async () => {
    const values = [`${SAID}\n    at ${SAID} (${SAID}.ts:1:1)`]
    const err = new DrizzleQueryError('insert into "x" ("name") values ($1)', values, postgres())
    const line = await log({ err }, 'Unhandled error')
    expect(line).toMatchObject({ 'error.cause.code': '23505' })
    expect(sent()).not.toContain(SAID)
  })

  it('a message that looks like a stack takes the stack down with it', async () => {
    await log({ err: new Error(`hello\n    at ${SAID} (${SAID}.ts:1:1)`) }, 'Unhandled error')
    await client.run(() =>
      client
        .span('step claim', () => {
          throw new Error(`${'x'.repeat(600)}\n    at ${SAID} (${SAID}.ts:1:1)`)
        })
        .catch(() => {})
    )
    expect(sent()).not.toContain(SAID)
  })
})

describe('spans', () => {
  it('names, attributes, statuses and events carry nothing said', async () => {
    await client.run(() =>
      client
        .span(
          `execute_tool ${SAID}`,
          span => {
            span.setAttributes({
              'gen_ai.tool.name': SAID,
              'langfuse.observation.status_message': SAID,
              'url.path': `/api/files/${SAID}`,
              'url.query': `q=${SAID}`,
              'db.query.text': `select '${SAID}' -- ${SAID}`,
              [SAID]: true,
            })
            span.addEvent(SAID, { text: SAID })
            throw postgres()
          },
          { kind: 'client' }
        )
        .catch(() => {})
    )
    await client.run(() => client.span(`${SAID} lunch`, () => {}))
    expect(spansPosted().map(s => s.name)).toEqual(['execute_tool other', 'span'])
    expect(attrs(spansPosted()[0]?.attributes)['db.query.text']).toBe('select ?')
    expect(sent()).not.toContain(SAID)
  })

  it('a tool’s own error text, which a tracer puts in the status, stays behind', async () => {
    const at = new Date()
    await client.run(() =>
      telemetryFor(cfg)?.spanSink?.({ kind: 'request' })?.([
        {
          traceId: 'a'.repeat(32),
          spanId: 'b'.repeat(16),
          name: 'execute_tool search_messages',
          kind: 'tool',
          startTime: at,
          endTime: at,
          status: 'error',
          statusMessage: `Nothing about ${SAID}`,
          attributes: {
            'gen_ai.tool.name': 'search_messages',
            'error.type': 'error',
            'langfuse.observation.status_message': SAID,
            'rocketflare.tags': [SAID],
          },
          content: { input: SAID, output: SAID },
          root: true,
        },
      ])
    )
    expect(spansPosted()[0]).toMatchObject({
      name: 'execute_tool search_messages',
      status: { code: 2, message: 'error' },
    })
    expect(sent()).not.toContain(SAID)
  })
})

describe('the way out', () => {
  it('sends nothing it cannot read, and does not quote it', async () => {
    const send = filteredFetch(fakeFetch as typeof fetch)
    const to = (signal: string, body: BodyInit) =>
      send(`https://houston.example.test/v1/${signal}`, { method: 'POST', body })
    await expect(to('logs', SAID)).rejects.toThrow(/^houston: a body the filter could not read/)
    await expect(to('profiles', '{}')).rejects.toThrow('not sent')
    await expect(to('logs', new Blob([SAID]))).rejects.toThrow('not sent')
    expect(posts).toHaveLength(0)
  })

  it('drops what is not in the OTLP shape it knows', () => {
    const odd = { [SAID]: SAID, resourceLogs: [{ [SAID]: 1, scopeLogs: [{ logRecords: [SAID] }] }] }
    expect(JSON.stringify(filterBody('logs', odd))).not.toContain(SAID)
  })
})
