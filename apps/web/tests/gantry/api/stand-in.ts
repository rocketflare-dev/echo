/** A stand-in for Gantry's `/mcp`, and the answers its tools give (Gantry's `docs/app/mcp.md`). It knows people by their token. */
import { allTables } from '@rocketflare/kit-sdk/db'
import type { setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import { connectAs, fakeVendor, type VendorCall } from '@rocketflare/kit-testkit/integrations'
import { gantryIntegration } from '@/gantry/server/integration'

export const ADDRESS = 'https://gantry.example.com'
export const TASK = `${ADDRESS}/tasks/3f0c5f2e-8f5e-4a55-9d3a-0c9d4f2b7a11`
export const ISSUE = `${ADDRESS}/organisations/acme/shop/issues/41`
export const REPOSITORY = `${ADDRESS}/organisations/acme/shop`
export const PULL = 'https://github.com/acme/shop/pull/12'
export const NEW_TASK = `${ADDRESS}/tasks/77777777-8f5e-4a55-9d3a-0c9d4f2b7a11`
export const STOP = '5b1f4f9e-26a5-4a0e-8a5e-9f6ce9d7a001'

const starting = {
  aboutUsd: { easy: 0.6, hard: 2.1 },
  difficulty: null,
  asksBeforeUsd: 10,
}
export const question = {
  id: 'email',
  text: 'Which email address should the invoice go to?',
  options: ['Billing', 'Delivery'],
  recommended: 'Billing',
  reason: 'It is what the order has.',
}
export const stop = (more: object = {}) => ({
  id: STOP,
  kind: 'questions',
  title: 'A question before I go on',
  detail: 'Orders have two addresses.',
  questions: [question],
  askedAt: '2027-01-01T10:00:00.000Z',
  canAnswer: true,
  decisions: ['answer', 'end'],
  whyNot: null,
  ...more,
})
export const task = (more: object = {}) => ({
  id: 'x',
  url: TASK,
  title: 'Fix issue 41',
  type: 'fix',
  repository: 'acme/shop',
  state: 'parked',
  stateText: 'Waiting for an answer',
  step: 'Agent build',
  difficulty: 'easy',
  costUsd: 1.84,
  pullRequestUrl: null,
  problem: null,
  stop: stop(),
  answered: [],
  canSendNote: true,
  canEnd: true,
  canStartAgain: false,
  startingAgain: null,
  outsideText: { fields: [], note: '' },
  ...more,
})
export const issue = (more: object = {}) => ({
  number: 41,
  url: ISSUE,
  repository: 'acme/shop',
  title: 'The total is wrong',
  open: true,
  category: 'bug',
  difficulty: 'easy',
  security: false,
  onHold: false,
  triaging: false,
  reason: 'The sum leaves out the delivery.',
  task: null,
  canStartWork: true,
  canTriage: true,
  work: 'fix',
  starting: { ...starting, difficulty: 'easy' },
  ...more,
})
export const repository = (more: object = {}) => ({
  id: 'r',
  url: REPOSITORY,
  name: 'acme/shop',
  appName: 'Acme Shop',
  status: 'ok',
  version: '1.26.0',
  newestVersion: '1.28.1',
  behind: 3,
  paused: false,
  upgrade: null,
  problem: null,
  canUpgrade: true,
  versions: ['1.28.1', '1.27.2'],
  starting,
  ...more,
})

export interface ToolCall {
  tool: string
  args: Record<string, unknown>
  token: string
}
/** What a tool answers: an object, a refusal, or a response of its own. */
export type Answer = object | Refusal | Response
export class Refusal {
  constructor(
    readonly error: string,
    readonly message = ''
  ) {}
}

const TOOLS = [
  ...['gantry_get_task', 'gantry_get_issue', 'gantry_get_repository', 'gantry_answer'],
  ...['gantry_send_note', 'gantry_end_task', 'gantry_start_again', 'gantry_start_issue_work'],
  ...['gantry_triage_issue', 'gantry_start_upgrade'],
]

export function gantryStandIn() {
  const calls: ToolCall[] = []
  const now = {
    down: false,
    tools: TOOLS,
    answers: {} as Record<string, Answer | ((call: ToolCall) => Answer)>,
  }
  const text = (words: string) => [{ type: 'text', text: words }]

  function result(message: { method: string; params?: Record<string, unknown> }, token: string) {
    if (message.method === 'server/discover')
      return {
        supportedVersions: ['2026-07-28'],
        capabilities: { tools: {} },
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'Gantry', version: '1' } },
      }
    if (message.method === 'tools/list')
      return {
        tools: now.tools.map(name => ({ name, inputSchema: { type: 'object', properties: {} } })),
        ttlMs: 60_000,
        cacheScope: 'private',
      }
    const call = {
      tool: String(message.params?.name),
      args: (message.params?.arguments ?? {}) as ToolCall['args'],
      token,
    }
    calls.push(call)
    const given = now.answers[call.tool] ?? {}
    const answer = typeof given === 'function' ? given(call) : given
    if (answer instanceof Response) return answer
    if (answer instanceof Refusal)
      return { isError: true, content: text(JSON.stringify({ ...answer, hint: 'For a model' })) }
    return { content: text('For a model'), structuredContent: answer }
  }

  const vendor = fakeVendor({
    hosts: ['gantry.example.com'],
    routes: {
      'POST /mcp': (request: VendorCall) => {
        if (now.down) return new Response('broken', { status: 500 })
        const message = JSON.parse(request.body ?? '{}')
        const token = request.headers.get('authorization')?.replace('Bearer ', '') ?? ''
        const said = result(message, token)
        return said instanceof Response
          ? said
          : {
              jsonrpc: '2.0',
              id: message.id,
              result: { resultType: 'complete', ...said },
            }
      },
      'POST /oauth/revoke': () => new Response(null, { status: 200 }),
    },
  })
  return {
    vendor,
    calls,
    now,
    reset() {
      calls.length = 0
      vendor.reset()
      Object.assign(now, {
        down: false,
        tools: TOOLS,
        answers: {
          gantry_get_task: task(),
          gantry_get_issue: issue(),
          gantry_get_repository: repository(),
        },
      })
    },
  }
}

/** `person`'s own account, in a workspace that allows MCP servers. */
export async function connectGantry(
  db: ReturnType<typeof setupTestDatabase>,
  tenantId: string,
  person: { id: string },
  access: string,
  baseUrl = ADDRESS
) {
  await db
    .insert(allTables(db).integrationOrgSettings)
    .values({ tenantId, mcpServers: 'any' })
    .onConflictDoNothing()
  const who = { id: person.id }
  return connectAs(db, { id: tenantId }, who, gantryIntegration, { access }, { baseUrl })
}
