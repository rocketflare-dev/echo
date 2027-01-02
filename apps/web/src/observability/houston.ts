/**
 * houston: the Worker's logs, request spans, SQL spans and a copy of the AI spans, plus the metrics
 * made from them, posted to houston over OTLP/HTTP JSON (`@rocketflare/houston-otel`). On only with
 * both `HOUSTON_OTLP_ENDPOINT` (a var) and `HOUSTON_API_KEY` (a secret), and not
 * `HOUSTON_ENABLED=false`; without them every function here hands back what it was given.
 *
 * Everything sent goes through `./houston-filter.ts`, which decides what may leave.
 *
 * It reaches the kit through its public seams, in `src/kit.ts` (`telemetryFor`,
 * `dbInstrumentationFor`, `tracedSelf`), `api/index.ts` (`houstonRequests`)
 * and `src/worker.ts` (the cron, queue, Workflow and relay entries).
 */
import type { WorkflowStep } from 'cloudflare:workers'
import {
  createHouston,
  type Houston,
  houstonOptionsFromEnv,
  withRequest,
  withStep,
} from '@rocketflare/houston-otel'
import { genAiSpanSink } from '@rocketflare/houston-otel/genai'
import { houstonMiddleware, routeOf } from '@rocketflare/houston-otel/hono'
import { pinoTransmit } from '@rocketflare/houston-otel/pino'
import {
  instrumentNeonHttp,
  instrumentPgPool,
  instrumentPostgresJs,
} from '@rocketflare/houston-otel/sql'
import type { DatabaseInstrumentation } from '@rocketflare/kit-core/db/client'
import type { AppEnv } from '@rocketflare/kit-core/http/types'
import type { LogTransmit } from '@rocketflare/kit-core/observability/logger'
import type { Telemetry } from '@rocketflare/kit-core/observability/telemetry'
import { DISPATCH_HOST, DISPATCH_PATH } from '@rocketflare/kit-platform-cloudflare/dispatch'
import type { CloudflarePlatformOptions } from '@rocketflare/kit-platform-cloudflare/platform'
import type { MiddlewareHandler } from 'hono'
import { type AppConfig, loadConfig } from '../config'
import { filteredFetch } from './houston-filter'

export const SERVICE_NAME = 'echo'

const instances = new WeakMap<AppConfig, Houston>()

function create(cfg: AppConfig): Houston {
  return createHouston(
    houstonOptionsFromEnv(cfg, {
      serviceName: SERVICE_NAME,
      serviceVersion: cfg.RELEASE_VERSION,
      environment: cfg.APP_ENV,
      enabled: cfg.HOUSTON_ENABLED,
      dbQueryText: cfg.HOUSTON_DB_QUERY_TEXT,
      metrics: cfg.HOUSTON_METRICS,
      // The global `fetch` read at each call, so a test's stand-in is met.
      fetch: filteredFetch((input, init) => fetch(input, init)),
      // To the console, never through pino: a pino line would come back here.
      onExportError: (error, signal) =>
        console.warn(
          `houston: ${signal} export failed`,
          error instanceof Error ? error.message : ''
        ),
    })
  )
}

/** The one instance per config, so one per isolate: `loadConfig` is memoised per env. */
export function houstonFor(cfg: AppConfig): Houston {
  let houston = instances.get(cfg)
  if (!houston) {
    houston = create(cfg)
    instances.set(cfg, houston)
  }
  return houston
}

/** For code that runs before `configMiddleware`: an env that fails validation is simply off. */
export function houstonForEnv(env: object): Houston {
  try {
    return houstonFor(loadConfig(env))
  } catch {
    return createHouston(null)
  }
}

/** The driver hooks `kit.database` hands `openDatabase`: one CLIENT span for each statement. */
export function dbInstrumentationFor(cfg: AppConfig): DatabaseInstrumentation | undefined {
  const houston = houstonFor(cfg)
  if (!houston.enabled) return undefined
  return {
    postgres: client => {
      instrumentPostgresJs(houston, client)
    },
    neonHttp: sql => {
      instrumentNeonHttp(houston, sql)
    },
    neonPool: pool => {
      instrumentPgPool(houston, pool)
    },
  }
}

/** For `cloudflarePlatform`: one span for each call to a workspace's live hub, which says nothing of whose it is. */
export function hubInstrumentationFor(cfg: AppConfig): CloudflarePlatformOptions {
  const houston = houstonFor(cfg)
  if (!houston.enabled) return {}
  return {
    instrumentHub: ({ operation }, call) => houston.span(`realtime.${operation}`, () => call()),
  }
}

/**
 * An agent run's own trace and the id of its top span, made from the run's id: its steps are
 * separate invocations with nothing else in common. A run is not in the trace of the request that
 * asked for it, where houston's list of traces would show only that request.
 */
function runTrace(runId: string) {
  const traceId = runId.replaceAll('-', '').toLowerCase()
  return { traceId, spanId: traceId.slice(0, 16) }
}

/**
 * `env` whose `SELF` sends the active span's `traceparent`, so the work a queue batch or cron tick
 * relays to the Worker's own `fetch` continues its trace (`houstonDispatch`).
 */
export function tracedSelf<E extends { SELF?: Fetcher }>(env: E, cfg: AppConfig): E {
  const self = env.SELF
  const houston = houstonFor(cfg)
  if (!self || !houston.enabled) return env
  const send = (input: RequestInfo | URL, init?: RequestInit) => {
    const traceparent = houston.traceparent()
    if (!traceparent) return self.fetch(input, init)
    const headers = new Headers(init?.headers)
    headers.set('traceparent', traceparent)
    return self.fetch(input, { ...init, headers })
  }
  // The relay calls `fetch` alone.
  return { ...env, SELF: { fetch: send } as unknown as Fetcher }
}

/** The active span, for a request the Worker makes of itself: its span is then under this one. */
export const traceparentFor = (cfg: AppConfig) => houstonFor(cfg).traceparent()

/** Whether the kit's relay sent it (`POST https://dispatch.internal/__internal/dispatch`). */
function isRelayed(request: Request): boolean {
  if (request.method !== 'POST') return false
  const url = new URL(request.url)
  return url.hostname === DISPATCH_HOST && url.pathname === DISPATCH_PATH
}

/**
 * The Worker's `fetch`, with relayed work under a SERVER span of its own: it is answered before the
 * app, and so before `houstonRequests`, which spans every other request.
 */
export function houstonDispatch<E extends object>(
  handler: (request: Request, env: E, ctx: ExecutionContext) => Response | Promise<Response>
) {
  const traced = withRequest<E, ExecutionContext, Request>(houstonForEnv, handler, {
    route: () => DISPATCH_PATH,
  })
  return async (request: Request, env: E, ctx: ExecutionContext): Promise<Response> =>
    isRelayed(request) ? traced(request, env, ctx) : handler(request, env, ctx)
}

/** One SERVER span a request. It goes before the request logger, so its lines are in the span. */
export const houstonRequests: MiddlewareHandler<AppEnv> = houstonMiddleware(
  c => houstonForEnv(c.env as object),
  {
    // `onError` logs every 5xx already.
    logErrors: false,
    attributes: c => {
      const tenantId = (c.get('auth') as { tenantId?: string | null } | undefined)?.tenantId
      return {
        'http.request.id': c.get('requestId'),
        ...(tenantId && { 'rocketflare.tenant_id': tenantId }),
      }
    },
  }
) as unknown as MiddlewareHandler<AppEnv>

/** The matched route on the request's own log line. It goes right after the request logger. */
export const houstonRoute: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next()
  c.get('logger').assign({ 'http.route': routeOf(c) })
}

/**
 * A run's Workflow `step` with each `do` run as an invocation of its own, in the run's trace.
 * Every call is made as a method of `step`, which in production is an RPC stub.
 */
export function houstonWorkflowStep(
  houston: Houston,
  step: WorkflowStep,
  runId: string
): WorkflowStep {
  if (!houston.enabled) return step
  const { traceId, spanId } = runTrace(runId)
  const traceparent = `00-${traceId}-${spanId}-01`
  const traced = (name: string, fn: unknown) => () =>
    withStep(houston, name, fn as () => Promise<unknown>, { traceparent })
  const stub = step as unknown as { do(name: string, ...rest: unknown[]): Promise<unknown> }
  const wrapped = {
    do: (name: string, ...rest: unknown[]) =>
      rest.length === 1
        ? stub.do(name, traced(name, rest[0]))
        : stub.do(name, rest[0], traced(name, rest[1])),
    waitForEvent: (...args: Parameters<WorkflowStep['waitForEvent']>) => step.waitForEvent(...args),
    sleep: (...args: Parameters<WorkflowStep['sleep']>) => step.sleep(...args),
    sleepUntil: (...args: Parameters<WorkflowStep['sleepUntil']>) => step.sleepUntil(...args),
  }
  return wrapped as unknown as WorkflowStep
}

/** An error's class, code and status, and its cause's: what stands in for its message. */
function errorFields(error: unknown): Record<string, unknown> {
  if (typeof error !== 'object' || error === null) return {}
  const { code, status, cause } = error as Record<string, unknown>
  const under = (typeof cause === 'object' && cause !== null ? cause : {}) as Record<
    string,
    unknown
  >
  return {
    'error.code': code,
    'error.status': status,
    'error.cause.type': under.type ?? under.name,
    'error.cause.code': under.code,
  }
}

/** Says only that jobs are about to run: each of them has a line and a span of its own. */
const UNSAID = 'queue: processing jobs batch'

/** Every log line but that one to houston, with an error's code beside its type. */
function logTransmit(houston: Houston): LogTransmit {
  const { send } = pinoTransmit(houston, { omit: ['env', 'release'] })
  return {
    send(level, event) {
      const [first, ...rest] = event.messages as unknown[]
      if (first === UNSAID || rest[0] === UNSAID) return
      const error =
        first && typeof first === 'object' ? (first as { err?: unknown }).err : undefined
      send(
        level,
        error
          ? { ...event, messages: [{ ...(first as object), ...errorFields(error) }, ...rest] }
          : event
      )
    },
  }
}

/**
 * houston as the app's telemetry (`platform.telemetry`): a copy of each tracer's spans and of every
 * log line at or above `LOG_LEVEL`. Null with houston off.
 */
export function telemetryFor(cfg: AppConfig): Telemetry | null {
  const houston = houstonFor(cfg)
  if (!houston.enabled) return null
  return {
    spanSink(origin) {
      // The run's own spans: the top one, `invoke_agent <key>`, sent when it settles. The other only
      // marks that it started, which its steps say.
      if (origin.kind === 'agent-run') {
        const send = genAiSpanSink(houston, { parent: null })
        return spans =>
          send(
            spans.flatMap(span =>
              span.runId && !span.parentSpanId ? [{ ...span, ...runTrace(span.runId) }] : []
            )
          )
      }
      const sink = genAiSpanSink(houston)
      const root = origin.remoteParentSpanId
      // A step's spans name the run's root, which never arrives: they hang under the step instead.
      return spans =>
        sink(
          spans.map(span =>
            root && span.parentSpanId === root ? { ...span, parentSpanId: undefined } : span
          )
        )
    },
    logTransmit: logTransmit(houston),
  }
}
