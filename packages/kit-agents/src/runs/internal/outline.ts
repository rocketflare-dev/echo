/**
 * App edit (Echo). The outline of a run in a members-only unit: what an owner or an admin of the organisation sees of
 * somebody else's. Who asked, when, how it ended, which tools it called and what it cost; never what was asked, answered,
 * read or said, nor where. The run itself stays its requester's alone (`canSeeRun`), and nobody acts on it from here.
 *
 * Everything is written out field by field, so what a run comes to hold later is left out until somebody adds it here.
 */
import type { AgentRun, AgentRunEvent } from '@rocketflare/kit-contracts/registry/agents'
import { isMembersOnlyDomain } from '@rocketflare/kit-core/permissions/internal/access-sql'
import type { SQL } from 'drizzle-orm'
import type { AgentRunRow } from '../tables/agent-runs'
import { isTenantRunAdmin, type RunCaller, type RunViewer, visibleRunsSql } from './visibility'

/** By the role held here: a visiting platform admin has every right in the matrix, and no say in this. */
const seesOutlines = (auth: RunViewer): boolean =>
  (auth.tenantUser?.role === 'owner' || auth.tenantUser?.role === 'admin') && isTenantRunAdmin(auth)

export const mayOutline = (auth: RunViewer, run: { domain: string }): boolean =>
  isMembersOnlyDomain(run.domain) && seesOutlines(auth)

/** The runs a list or a count may hold: those the caller may open, and for an owner or admin the outlines too. */
export const listedRunsSql = (auth: RunCaller): SQL | undefined =>
  seesOutlines(auth) ? undefined : visibleRunsSql(auth)

export const outlineOf = (row: AgentRunRow): AgentRun => ({
  outline: true,
  id: row.id,
  tenantId: row.tenantId,
  agentKey: row.agentKey,
  status: row.status,
  input: null,
  output: null,
  error: null,
  committed: null,
  requestedByUserId: row.requestedByUserId,
  instanceId: null,
  attempt: row.attempt,
  startedAt: row.startedAt,
  finishedAt: row.finishedAt,
  cancelRequestedAt: row.cancelRequestedAt,
  createdAt: row.createdAt,
  exclusive: true,
  batchId: null,
  triggerEvent: null,
  triggerEventId: null,
  agentVersion: row.agentVersion,
  workerVersionId: null,
  parentRunId: row.parentRunId,
  domain: row.domain,
  visibility: row.visibility,
  subject: null,
})

/** A call by a name no tool has: the name is the model's, so it could be anybody's words. */
export const UNNAMED_TOOL = 'unknown_tool'
const LOAD_TOOLS = 'load_tools'

type Data = Record<string, unknown>
const dataOf = (event: AgentRunEvent): Data =>
  event.data && typeof event.data === 'object' ? (event.data as Data) : {}
const word = (value: unknown) =>
  typeof value === 'string' && /^[\w.@/:-]{1,128}$/.test(value) ? value : undefined
const count = (value: unknown) => (typeof value === 'number' ? value : 0)
const said = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value ?? ''))

/** The tools `load_tools` says it loaded. What it was asked for may be words of the model's. */
const loadedBy = (result: unknown) =>
  /yours to call from now on: ([\w-]+(?:, [\w-]+)*)/.exec(said(result))?.[1]?.split(', ') ?? []

/** Its calls alone, each with its tool's or model's name, how it ended and its tokens. */
export function outlineEvents(events: readonly AgentRunEvent[]): AgentRunEvent[] {
  const ends = new Map<string, Data>()
  for (const event of events) {
    const data = dataOf(event)
    if (event.type === 'tool.end' && typeof data.toolCallId === 'string')
      ends.set(data.toolCallId, data)
  }
  return events.flatMap((event): AgentRunEvent[] => {
    if (event.type !== 'tool.start' && event.type !== 'tool.end') return []
    const data = dataOf(event)
    const end = ends.get(String(data.toolCallId))
    const isModel = data.kind === 'model'
    const unknown =
      !end ||
      end.failure === 'unknown_tool' ||
      (end.isError === true && said(end.result).includes('Unknown tool'))
    const shared = {
      name: isModel || !unknown ? (word(data.name) ?? UNNAMED_TOOL) : UNNAMED_TOOL,
      ...(typeof data.toolCallId === 'string' && { toolCallId: data.toolCallId }),
      ...(isModel && { kind: 'model' as const }),
    }
    const of = (rest: Data) => [
      { id: event.id, runId: event.runId, seq: event.seq, type: event.type, at: event.at, data: { ...shared, ...rest } },
    ]
    if (event.type === 'tool.start')
      return of(shared.name === LOAD_TOOLS ? { input: { names: loadedBy(end?.result) } } : {})
    const usage = (data.result as { usage?: Data } | null | undefined)?.usage
    const failure = word(data.failure)
    return of({
      isError: data.isError === true,
      ...(failure && { failure }),
      ...(isModel && {
        result: {
          usage: {
            inputTokens: count(usage?.inputTokens),
            outputTokens: count(usage?.outputTokens),
          },
        },
      }),
    })
  })
}
