/**
 * What may leave the Worker for houston. Echo holds private conversations and houston is read by
 * people who are not in them, so every POST to it is rebuilt here from an allowlist: a field nobody
 * listed is dropped, and a listed one leaves only if its value has the shape listed with it.
 *
 * `filteredFetch` is the `fetch` handed to the houston client (`./houston.ts`), the only way logs,
 * spans and metrics go out: nothing upstream has to be careful for this to hold, and what it cannot
 * read it does not send.
 *
 * Free text never passes. A log line's message leaves only if it is written out in the source
 * (`./log-messages.ts`), so it cannot hold anything a person typed; an error leaves as its type, its
 * code and its stack's places in the code, never its message.
 */
import { redactSql } from '@rocketflare/houston-otel/sql'
import { LOG_MESSAGES } from './log-messages'

type Json = Record<string, unknown>
type Scalar = string | number | boolean
type Value = Scalar | Scalar[]
/** The value as it may leave, or undefined to drop the attribute. */
type Rule = (value: Value) => Value | undefined

export const WITHHELD = 'message withheld'

// ---- Shapes ------------------------------------------------------------------------------------

const text =
  (shape: RegExp, max = 64): Rule =>
  value =>
    typeof value === 'string' && value.length <= max && shape.test(value) ? value : undefined
const number: Rule = value =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined
const boolean: Rule = value => (typeof value === 'boolean' ? value : undefined)
const either =
  (...rules: Rule[]): Rule =>
  value => {
    for (const rule of rules) {
      const kept = rule(value)
      if (kept !== undefined) return kept
    }
    return undefined
  }
const oneOf = (...allowed: string[]): Rule => {
  const set = new Set(allowed)
  return value => (typeof value === 'string' && set.has(value) ? value : undefined)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const uuid = text(UUID)
/** A name the code gives something: a job type, an agent's key, a unit's id. */
const word = text(/^[a-z][a-zA-Z0-9]*(?:[-_.:/#][a-zA-Z0-9]+)*$/)
/** An error's class or code: `TypeError`, `not_found`, `ECONNREFUSED`, a SQLSTATE, a status. */
const errorType = text(
  /^(?:[A-Z][A-Za-z]+|[a-z]+(?:[_.-][a-z0-9]+)*|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*|[0-9A-Z]{5}|\d{3}|_OTHER)$/
)
const model = text(/^@?\w[\w.:/-]*$/, 128)
const version = text(/^[\w@/.+-]+$/)
const cron = text(/^(?:[\d*,/#LW-]|MON|TUE|WED|THU|FRI|SAT|SUN)+(?: (?:[\d*,/#LW-]|[A-Z]{3})+){4}$/)
const method = oneOf('GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', '_OTHER')
const table = text(/^[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*$/, 128)
const operation = text(/^[A-Z]+(?: [A-Z]+)*$/)
/** A route as the code writes it, `/api/x/:id`: an id in it means it is a path, not a route. */
const route: Rule = value =>
  typeof value === 'string' &&
  value.length <= 200 &&
  /^\/[\w\-./:*{}?+()[\]^$\\|]*$/.test(value) &&
  !/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(value)
    ? value
    : undefined
const sql: Rule = value => (typeof value === 'string' ? redactSql(value, 2048) : undefined)
const finishReasons: Rule = value => {
  const kept = [value].flat().filter(v => word(v) !== undefined)
  return kept.length > 0 ? kept : undefined
}
/**
 * The tools an agent is given, for a log line or a metric. A model may call one that does not exist, by
 * any name it likes. A span says which it was (`HELD`), so there any tool's name may leave: the code's,
 * or a connected service's under the short name its server was added by.
 */
const HELD = 'rocketflare.tool.held'
const TOOLS = new Set([
  'ask_human',
  'find_people',
  'load_tools',
  'mcp_tool_instructions',
  'search_knowledge',
  'search_messages',
  'list_decisions',
  'submit_answer',
  'submit_facts',
  'submit_judgments',
  'submit_summary',
  'web_fetch_page',
  'web_search',
])
const heldTool = text(/^[a-zA-Z][a-zA-Z0-9_-]*$/)
/** Names of tools the run held, which the kit alone writes: never one a model made up. */
const heldTools: Rule = value => [value].flat().filter(v => heldTool(v) !== undefined)
const tool: Rule = value => (typeof value === 'string' && TOOLS.has(value) ? value : 'other')

// ---- Attributes --------------------------------------------------------------------------------

const listed = (rule: Rule, ...keys: string[]): [string, Rule][] => keys.map(key => [key, rule])

/** Every attribute that may leave, on a span, a log line or a metric. */
const ATTRIBUTES = new Map<string, Rule>([
  // The request.
  ...listed(method, 'http.request.method', 'req.method', 'method'),
  ...listed(route, 'http.route'),
  ...listed(number, 'http.response.status_code', 'res.status', 'responseTime'),
  ...listed(uuid, 'http.request.id', 'reqId', 'requestId'),
  // Whose work it was: ids alone.
  ...listed(uuid, 'rocketflare.tenant_id', 'rocketflare.run_id', 'rocketflare.conversation_id'),
  ...listed(uuid, 'gen_ai.conversation.id', 'user.id'),
  ...listed(boolean, 'rls.enabled', 'rls.scoped', 'rocketflare.rls.enabled'),
  ...listed(boolean, 'rocketflare.rls.scoped'),
  // The database.
  ...listed(word, 'db.system.name'),
  ...listed(operation, 'db.operation.name'),
  ...listed(table, 'db.collection.name'),
  ...listed(sql, 'db.query.text'),
  ...listed(errorType, 'db.response.status_code'),
  ...listed(number, 'db.response.returned_rows', 'db.operation.batch.size'),
  // Cron ticks, queue batches and Workflow steps.
  ...listed(word, 'faas.trigger', 'messaging.system', 'messaging.operation.type'),
  ...listed(word, 'messaging.destination.name', 'workflow.step.name'),
  ...listed(cron, 'faas.cron', 'cron'),
  ...listed(text(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/), 'faas.time'),
  ...listed(number, 'messaging.batch.message_count'),
  // Model calls.
  ...listed(word, 'gen_ai.operation.name', 'gen_ai.provider.name', 'gen_ai.agent.name'),
  ...listed(word, 'gen_ai.token.type', 'rocketflare.provider'),
  ...listed(model, 'gen_ai.request.model', 'gen_ai.response.model', 'model'),
  ...listed(tool, 'gen_ai.tool.name', 'tool'),
  ...listed(finishReasons, 'gen_ai.response.finish_reasons'),
  ...listed(number, 'gen_ai.request.max_tokens', 'gen_ai.request.temperature'),
  ...listed(number, 'gen_ai.usage.input_tokens', 'gen_ai.usage.output_tokens'),
  ...listed(number, 'gen_ai.usage.cache_read.input_tokens'),
  ...listed(number, 'gen_ai.usage.cache_creation.input_tokens'),
  ...listed(number, 'rocketflare.attempt', 'rocketflare.embeddings.count'),
  ...listed(number, 'rocketflare.rerank.candidates', 'rocketflare.rerank.latency_ms'),
  ...listed(boolean, 'rocketflare.rerank.applied', 'rocketflare.eval'),
  // Calls to a connected service: which, whose connection, and as whom. Ids and the code's own words.
  ...listed(word, 'rocketflare.integration.id', 'rocketflare.integration.product'),
  ...listed(uuid, 'rocketflare.integration.connection_id', 'rocketflare.integration.mcp_server_id'),
  ...listed(uuid, 'rocketflare.integration.inbox_id', 'rocketflare.integration.delivery_id'),
  ...listed(text(/^(?:org|user:[0-9a-f-]{36})$/), 'rocketflare.integration.connection_owner'),
  ...listed(
    text(/^(?:person|system:[a-z][a-z0-9:_-]*|act_as:[0-9a-f-]{36})$/),
    'rocketflare.integration.acting_as'
  ),
  ...listed(boolean, HELD),
  // Of a run's tools: how many it had and was sent, what that cost, and which it loaded to use.
  ...listed(number, 'rocketflare.tools.held', 'rocketflare.tools.sent'),
  ...listed(number, 'rocketflare.tools.definition_tokens', 'rocketflare.tools.card_tokens'),
  ...listed(heldTools, 'rocketflare.tools.loaded'),
  ...listed(number, 'rocketflare.tools.not_found'),
  // Typed questions to a decision model: how many and by which, never what they ask.
  ...listed(word, 'rocketflare.decision.key', 'rocketflare.decision.method'),
  ...listed(number, 'rocketflare.decision.questions'),
  // Errors: `error.*` is added to a log line by `houston.ts`, since `exception.*` has no code.
  ...listed(errorType, 'error.type', 'error.code', 'error.cause.type', 'error.cause.code'),
  ...listed(errorType, 'exception.type', 'code'),
  ...listed(number, 'error.status'),
  // What the kit's and Echo's log lines say of their work.
  ...listed(word, 'handler', 'workflow', 'jobType', 'task', 'agentKey', 'event', 'unit', 'plugin'),
  ...listed(word, 'pluginId', 'integrationId', 'provider', 'outcome', 'type', 'step', 'trigger'),
  ...listed(either(number, word), 'status'),
  ...listed(number, 'attempt', 'attempts', 'delaySeconds', 'messages', 'spans', 'queued'),
  ...listed(number, 'refused', 'used', 'max', 'depth', 'round', 'seq', 'chunkCount', 'deliveries'),
  ...listed(number, 'events', 'failures', 'failed', 'pending', 'written', 'deleted', 'sessions'),
  ...listed(either(uuid, text(/^[0-9a-f]{32}$/)), 'messageId', 'jobId'),
  ...listed(
    uuid,
    'tenantId',
    'userId',
    'byUserId',
    'runId',
    'conversationId',
    'channelId',
    'rootId'
  ),
  ...listed(uuid, 'eventId', 'fileId', 'uploadId', 'documentId', 'approvalId', 'interruptId'),
  ...listed(boolean, 'otel.metric.overflow'),
  // The resource.
  ...listed(word, 'service.name', 'deployment.environment.name', 'cloud.provider'),
  ...listed(word, 'cloud.platform', 'telemetry.sdk.language', 'process.runtime.name'),
  ...listed(version, 'service.version', 'telemetry.sdk.name', 'telemetry.sdk.version'),
  ...listed(version, 'process.runtime.version'),
])

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : [])
const string = (value: unknown): string => (typeof value === 'string' ? value : '')

/** An OTLP `AnyValue` as a plain value; undefined for a kind the client never writes. */
function decode(value: unknown): Value | undefined {
  if (!isObject(value)) return undefined
  if (typeof value.stringValue === 'string') return value.stringValue
  if (typeof value.boolValue === 'boolean') return value.boolValue
  if (value.intValue !== undefined) return Number(value.intValue)
  if (typeof value.doubleValue === 'number') return value.doubleValue
  if (isObject(value.arrayValue)) {
    const values = list(value.arrayValue.values).map(decode)
    return values.filter((v): v is Scalar => v !== undefined && !Array.isArray(v))
  }
  return undefined
}

function encode(value: Value): Json {
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } }
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'boolean') return { boolValue: value }
  return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value }
}

const read = (attributes: unknown) =>
  new Map(list(attributes).map(({ key, value }) => [string(key), decode(value)]))
type Read = ReturnType<typeof read>

function kept(attributes: Read): Map<string, Value> {
  const out = new Map<string, Value>()
  for (const [key, value] of attributes) {
    const safe = value === undefined ? undefined : ATTRIBUTES.get(key)?.(value)
    if (safe !== undefined) out.set(key, safe)
  }
  const called = attributes.get('gen_ai.tool.name')
  if (attributes.get(HELD) === true && called !== undefined) {
    out.set('gen_ai.tool.name', heldTool(called) ?? 'other')
  }
  return out
}

const written = (attributes: Map<string, Value>) =>
  [...attributes].map(([key, value]) => ({ key, value: encode(value) }))

// ---- Errors ------------------------------------------------------------------------------------

const FRAME =
  /^\s+at (?:async )?(?:new )?(?:([\w$.<>]+)(?: \[as [\w$]+\])? )?\(?(?:[^\s()]*\/)?([\w.-]+\.[cm]?[jt]sx?):(\d+):(\d+)\)?$/

/**
 * The places in the code a stack names, one frame a line, without the message above them. A stack
 * carries its message, and a line of that message may itself look like a frame, so a stack leaves
 * only under a message of one whole line (`err` in a log is cut at 500), and never a failed query's,
 * whose values the kit has already cut from the message but not from the stack.
 */
function frames(stack: string, message: string): string | undefined {
  if (/[\r\n]/.test(message) || message.length >= 490 || message.startsWith('Failed query')) {
    return undefined
  }
  const places = stack.split('\n').flatMap(line => {
    const [, name, file, row, column] = FRAME.exec(line) ?? []
    return file ? [`    at ${name ?? '<anonymous>'} (${file}:${row}:${column})`] : []
  })
  return places.length > 0 ? places.join('\n') : undefined
}

/** `exception.message` and `.stacktrace` as they may leave, onto what was kept of the rest. */
function withException(attributes: Read, out: Map<string, Value>): Map<string, Value> {
  const message = attributes.get('exception.message')
  if (message === undefined && !attributes.has('exception.type')) return out
  out.set('exception.message', WITHHELD)
  const stack = frames(string(attributes.get('exception.stacktrace')), string(message))
  if (stack) out.set('exception.stacktrace', stack)
  return out
}

// ---- Logs, spans and metrics -------------------------------------------------------------------

const hex = (value: unknown, length: number) =>
  typeof value === 'string' && value.length === length && /^[0-9a-f]+$/.test(value)
    ? value
    : undefined
const nanos = (value: unknown) => (/^\d{1,20}$/.test(String(value)) ? String(value) : '0')
const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
const SEVERITIES = /^(?:TRACE|DEBUG|INFO|WARN|ERROR|FATAL)$/i

const messages = new Set<string>(LOG_MESSAGES)
/** `<task>: failed for one organisation` (kit-core), the one message made with a name in it. */
const TASK_FAILED = /^([\w.-]{1,64}): failed for one organisation$/
/** Kit-core's too, but logged from a variable, which the list of messages leaves out. */
const FROM_VARIABLES = new Set([
  'Request completed',
  'jobs: tenant not active, acknowledged without running',
  'jobs: the job’s unit is off for this organisation, acknowledged without running',
  'jobs: refused, its enqueuer lost access, acknowledged without running',
  'TENANT ISOLATION VIOLATION: a row-level security policy rejected a write',
  'TENANT SCOPE CONFLICT: a nested scope asked for a different tenant',
  'DATABASE UNAVAILABLE: could not obtain a database connection',
])
const safeMessage = (body: string) =>
  messages.has(body) || FROM_VARIABLES.has(body) || TASK_FAILED.test(body) ? body : WITHHELD

/**
 * The one line a request writes (`requestLogger`), said by its method, route and status: its own
 * message is `Request completed` or an error's, and its path is one a person may have typed. A
 * refused request is a warning: the logger calls a 401 an error, as it does a failure of Echo's.
 */
function requestLine(attributes: Map<string, Value>) {
  const status = attributes.get('res.status')
  if (typeof status !== 'number') return undefined
  const [verb, at] = [attributes.get('req.method'), attributes.get('http.route')]
  if (verb) attributes.set('http.request.method', verb)
  attributes.set('http.response.status_code', status)
  return {
    body: { stringValue: [verb, at, status].filter(Boolean).join(' ') },
    ...(status >= 400 && status < 500 && { severityNumber: 13, severityText: 'WARN' }),
  }
}

/** Which job is done, in the line itself. */
const ofJob = (message: string, attributes: Map<string, Value>) =>
  message === 'jobs: done' && attributes.has('jobType')
    ? `${message} ${attributes.get('jobType')}`
    : message

function log(record: Json): Json {
  const attributes = read(record.attributes)
  const out = withException(attributes, kept(attributes))
  const request = requestLine(out)
  const traceId = hex(record.traceId, 32)
  const spanId = hex(record.spanId, 16)
  return {
    timeUnixNano: nanos(record.timeUnixNano),
    observedTimeUnixNano: nanos(record.observedTimeUnixNano),
    severityNumber: finite(record.severityNumber),
    severityText: SEVERITIES.test(string(record.severityText)) ? record.severityText : 'INFO',
    body: { stringValue: ofJob(safeMessage(string(decode(record.body))), out) },
    ...request,
    attributes: written(out),
    ...(traceId && spanId && { traceId, spanId }),
  }
}

/** The first word of a span's name when the code wrote it, and what may stand after it. */
const NAMED: Record<string, Rule> = {
  chat: model,
  embeddings: model,
  rerank: model,
  invoke_agent: word,
  invoke_workflow: word,
  decide: word,
  structured: word,
  process: word,
  step: word,
  execute_tool: tool,
  // A tool another app called over Echo's own MCP server: named by the code, or the call is refused.
  mcp: heldTool,
  retrieval: oneOf('search_chunks'),
  cron,
}
const WHOLE_NAMES = oneOf(
  'transaction',
  'feedback',
  'run started',
  'ingest document',
  'knowledge context',
  'knowledge extract',
  'knowledge judge entities',
  'knowledge judge values',
  'realtime.accept',
  'realtime.toTenant',
  'realtime.toUser',
  'realtime.toUsers',
  'realtime.closeSockets'
)

/** A span's name, made again from its attributes where they say it. */
function spanName(name: string, attributes: Map<string, Value>): string {
  const service = attributes.get('rocketflare.integration.id')
  if (service && name.startsWith('integration.fetch ')) return `integration.fetch ${service}`
  const called = attributes.get('gen_ai.tool.name')
  if (called && name.startsWith('execute_tool ')) return `execute_tool ${called}`
  const verb = attributes.get('http.request.method')
  if (verb) return [verb, attributes.get('http.route')].filter(Boolean).join(' ')
  const statement = attributes.get('db.operation.name')
  if (statement) {
    return [statement, attributes.get('db.collection.name')].filter(Boolean).join(' ')
  }
  if (WHOLE_NAMES(name) || /^(?:execute#|extract section )\d+$/.test(name)) return name
  const [, first = '', rest = ''] = /^(\S+) (.+)$/.exec(name) ?? []
  const target = Object.hasOwn(NAMED, first) ? NAMED[first]?.(rest) : undefined
  if (target !== undefined) return `${first} ${target}`
  return Object.hasOwn(NAMED, first) ? first : 'span'
}

function span(data: Json): Json {
  const attributes = kept(read(data.attributes))
  const parentSpanId = hex(data.parentSpanId, 16)
  const events = list(data.events)
    .filter(event => event.name === 'exception')
    .map(event => {
      const said = read(event.attributes)
      return {
        timeUnixNano: nanos(event.timeUnixNano),
        name: 'exception',
        attributes: written(withException(said, kept(said))),
      }
    })
  const code = isObject(data.status) ? finite(data.status.code) : 0
  // The message of a failed span is the error's own, or a tool's answer: its type instead.
  const status = attributes.get('http.response.status_code')
  const failure = attributes.get('error.type') ?? (status === undefined ? '' : `HTTP ${status}`)
  return {
    traceId: hex(data.traceId, 32) ?? '0'.repeat(32),
    spanId: hex(data.spanId, 16) ?? '0'.repeat(16),
    ...(parentSpanId && { parentSpanId }),
    name: spanName(string(data.name), attributes),
    kind: finite(data.kind),
    startTimeUnixNano: nanos(data.startTimeUnixNano),
    endTimeUnixNano: nanos(data.endTimeUnixNano),
    attributes: written(attributes),
    events,
    status: { code, ...(code === 2 && failure !== '' && { message: String(failure) }) },
  }
}

const METRICS = oneOf(
  'http.server.request.duration',
  'db.client.operation.duration',
  'gen_ai.client.operation.duration',
  'gen_ai.client.token.usage',
  'houston.gen_ai.cost'
)
const UNITS = oneOf('s', '{token}', 'USD')

function metric(data: Json): Json[] {
  const name = METRICS(string(data.name))
  if (!name) return []
  const points = (from: unknown, rest: (point: Json) => Json) =>
    list(isObject(from) ? from.dataPoints : undefined).map(point => ({
      attributes: written(kept(read(point.attributes))),
      startTimeUnixNano: nanos(point.startTimeUnixNano),
      timeUnixNano: nanos(point.timeUnixNano),
      ...rest(point),
    }))
  const temporality = (from: Json) => ({
    aggregationTemporality: finite(from.aggregationTemporality),
  })
  return [
    {
      name,
      unit: UNITS(string(data.unit)) ?? '',
      ...(isObject(data.histogram) && {
        histogram: {
          dataPoints: points(data.histogram, point => ({
            count: nanos(point.count),
            sum: finite(point.sum),
            min: finite(point.min),
            max: finite(point.max),
            bucketCounts: Array.isArray(point.bucketCounts) ? point.bucketCounts.map(nanos) : [],
            explicitBounds: Array.isArray(point.explicitBounds)
              ? point.explicitBounds.map(finite)
              : [],
          })),
          ...temporality(data.histogram),
        },
      }),
      ...(isObject(data.sum) && {
        sum: {
          dataPoints: points(data.sum, point => ({ asDouble: finite(point.asDouble) })),
          ...temporality(data.sum),
          isMonotonic: data.sum.isMonotonic === true,
        },
      }),
    },
  ]
}

const scoped = (from: Json, items: Json) => {
  const scope = isObject(from.scope) ? from.scope : {}
  const [name, release] = [version(string(scope.name)), version(string(scope.version))]
  return { scope: { ...(name && { name }), ...(release && { version: release }) }, ...items }
}
const resource = (from: Json) => ({
  attributes: written(kept(read(isObject(from.resource) ? from.resource.attributes : undefined))),
})

/** One OTLP/JSON body holding only what may leave. `signal` is the last part of the URL. */
export function filterBody(signal: string, body: unknown): Json {
  const from = isObject(body) ? body : {}
  switch (signal) {
    case 'logs':
      return {
        resourceLogs: list(from.resourceLogs).map(r => ({
          resource: resource(r),
          scopeLogs: list(r.scopeLogs).map(s =>
            scoped(s, { logRecords: list(s.logRecords).map(log) })
          ),
        })),
      }
    case 'traces':
      return {
        resourceSpans: list(from.resourceSpans).map(r => ({
          resource: resource(r),
          scopeSpans: list(r.scopeSpans).map(s => scoped(s, { spans: list(s.spans).map(span) })),
        })),
      }
    case 'metrics':
      return {
        resourceMetrics: list(from.resourceMetrics).map(r => ({
          resource: resource(r),
          scopeMetrics: list(r.scopeMetrics).map(s =>
            scoped(s, { metrics: list(s.metrics).flatMap(metric) })
          ),
        })),
      }
    default:
      throw new Error('houston: not a signal the filter knows, not sent')
  }
}

/** `send` for the houston client alone: each body filtered, and nothing sent that could not be. */
export function filteredFetch(send: typeof fetch): typeof fetch {
  return async (input, init) => {
    if (typeof init?.body !== 'string') throw new Error('houston: a body with no filter, not sent')
    const signal = new URL(String(input)).pathname.split('/').at(-1) ?? ''
    let body: Json
    try {
      body = filterBody(signal, JSON.parse(init.body))
    } catch {
      // A parser's message quotes what it read.
      throw new Error('houston: a body the filter could not read, not sent')
    }
    return send(input, { ...init, body: JSON.stringify(body) })
  }
}
