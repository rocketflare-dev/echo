/** What was posted to houston, read back from the stand-in `fetch` of the two houston API tests. */
import { createTestEnv } from '@rocketflare/kit-testkit/integration'

export const HOUSTON = 'https://houston.example.test'

type Kv = { key: string; value: Record<string, unknown> }
export const attrs = (list: Kv[] = []) =>
  Object.fromEntries(list.map(({ key, value }) => [key, Object.values(value)[0]]))

export interface PostedSpan {
  traceId: string
  spanId: string
  parentSpanId?: string
  name: string
  kind: number
  status: { code: number; message?: string }
  attributes: Kv[]
  events: { name: string; attributes: Kv[] }[]
}

export interface PostedLog {
  traceId?: string
  spanId?: string
  severityText: string
  body: { stringValue?: string }
  attributes: Kv[]
}

interface Post {
  url: string
  headers: Headers
  raw: string
  body: {
    resourceSpans?: { resource: { attributes: Kv[] }; scopeSpans: { spans: PostedSpan[] }[] }[]
    resourceLogs?: { scopeLogs: { logRecords: PostedLog[] }[] }[]
    resourceMetrics?: {
      scopeMetrics: {
        metrics: { name: string; histogram?: { dataPoints: { attributes: Kv[] }[] } }[]
      }[]
    }[]
  }
}

export const posts: Post[] = []
/** Set to make houston unreachable. */
export const houston = { failing: false }

/** Keeps what goes to houston and answers 200; anything else is answered 201 and not kept. */
export const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  if (!url.startsWith(HOUSTON)) return new Response(null, { status: 201 })
  const raw = String(init?.body)
  posts.push({ url, headers: new Headers(init?.headers), raw, body: JSON.parse(raw) })
  if (houston.failing) throw new TypeError('houston unreachable')
  return new Response(null, { status: 200 })
}

export const houstonEnv = (extra: Record<string, unknown> = {}) =>
  createTestEnv({
    HOUSTON_OTLP_ENDPOINT: HOUSTON,
    HOUSTON_API_KEY: 'hs_test',
    ...extra,
  } as Parameters<typeof createTestEnv>[0])

export const spansPosted = () =>
  posts.flatMap(p => p.body.resourceSpans ?? []).flatMap(r => r.scopeSpans.flatMap(s => s.spans))
export const resourcesPosted = () =>
  posts.flatMap(p => p.body.resourceSpans ?? []).map(r => attrs(r.resource.attributes))
export const logsPosted = () =>
  posts.flatMap(p => p.body.resourceLogs ?? []).flatMap(r => r.scopeLogs.flatMap(s => s.logRecords))
export const metricsPosted = () =>
  posts
    .flatMap(p => p.body.resourceMetrics ?? [])
    .flatMap(r => r.scopeMetrics.flatMap(s => s.metrics.map(m => m.name)))
