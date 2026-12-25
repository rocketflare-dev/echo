/**
 * houston: the Worker's logs, request spans, SQL spans and a copy of the AI spans, plus the metrics
 * made from them, posted to houston over OTLP/HTTP JSON (`@rocketflare/houston-otel`). On only with
 * both `HOUSTON_OTLP_ENDPOINT` (a var) and `HOUSTON_API_KEY` (a secret), and not
 * `HOUSTON_ENABLED=false`; without them every function here hands back what it was given.
 *
 * Everything sent goes through `./houston-filter.ts`, which decides what may leave.
 *
 * It reaches the kit through its public seams, in `src/kit.ts` (`telemetryFor`,
 * `dbInstrumentationFor`, `withRunTraceparent`, `tracedSelf`), `api/index.ts` (`houstonRequests`)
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
import type { Platform, RunEngine } from '@rocketflare/kit-core/platform/types'
import { DISPATCH_HOST, DISPATCH_PATH } from '@rocketflare/kit-platform-cloudflare/dispatch'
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

/**
 * `platform` whose durable runs carry the active span's `traceparent` in their params, so a run's
 * steps join the trace of the request or job that started it (`AgentRunWorkflow`, `src/worker.ts`).
 */
export function withRunTraceparent(platform: Platform, cfg: AppConfig): Platform {
  const { runs } = platform
  const houston = houstonFor(cfg)
  if (!runs || !houston.enabled) return platform
  const traced = <T extends { params?: unknown }>(options: T): T => {
    const traceparent = houston.traceparent()
    const { params } = options
    return traceparent && params && typeof params === 'object'
      ? { ...options, params: { ...params, traceparent } }
      : options
  }
  const createBatch = runs.createBatch?.bind(runs)
  const engine: RunEngine = {
    create: options => runs.create(traced(options)),
    get: id => runs.get(id),
    ...(createBatch && { createBatch: batch => createBatch(batch.map(traced)) }),
  }
  return { ...platform, runs: engine }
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
 * A Workflow's `step` with each `do` run as an invocation of its own, in the trace of `traceparent`.
 * Every call is made as a method of `step`, which in production is an RPC stub.
 */
export function houstonWorkflowStep(
  houston: Houston,
  step: WorkflowStep,
  traceparent: string | undefined
): WorkflowStep {
  if (!houston.enabled) return step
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

/** Every log line to houston, with an error's code beside its type. */
function logTransmit(houston: Houston): LogTransmit {
  const { send } = pinoTransmit(houston, { omit: ['env', 'release'] })
  return {
    send(level, event) {
      const [first, ...rest] = event.messages as unknown[]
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
      // The run's own two spans are recorded outside any step: here the run is its steps' spans.
      if (origin.kind === 'agent-run') return null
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
