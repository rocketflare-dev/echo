/**
 * `/agents`: every registered agent as one row — what it does, its newest run, and its last 30
 * days (runs, tokens, mean duration, cost) — with Run for a person who may start agents (an agent
 * only its own unit's code starts says so instead). Built to stay readable at fifty agents: one
 * row each, one request for every metric (`GET /api/agents/stats`). Beside it, in tabs (`?view=`): every run, where
 * the "waiting on you" link points, and what units add (extension `agents.sections`): messaging's background work.
 *
 * Members see metrics over their own runs, admin+ over every run — the stats route decides, as the
 * runs list does. Lazy in `App.tsx`.
 */
import { CpuChipIcon, PlayIcon } from '@heroicons/react/24/outline'
import type { Actions, Subjects } from '@rocketflare/kit-contracts/registry/permissions'
import {
  formatAvgDuration,
  formatTokens,
  formatUsd,
  runsSummary,
} from '@rocketflare/kit-ui/components/agents/agentMetrics'
import { RunAgentModal } from '@rocketflare/kit-ui/components/agents/RunAgentModal'
import { RunStatusBadge } from '@rocketflare/kit-ui/components/agents/RunStatusBadge'
import { RunsTable } from '@rocketflare/kit-ui/components/agents/RunsTable'
import { ABOVE_ROW, LINK_ROW, ROW_LINK } from '@rocketflare/kit-ui/components/agents/rowLink'
import { useUiExtensions } from '@rocketflare/kit-ui/components/plugins/plugin-extensions'
import {
  EmptyState,
  PageHeader,
  SectionPanel,
  SkeletonRows,
  type TabConfig,
  URLTabs,
} from '@rocketflare/kit-ui/components/shared'
import { timeAgo } from '@rocketflare/kit-ui/display/format'
import {
  useAgentList,
  useAgentStats,
  useAwaitingInterruptCount,
} from '@rocketflare/kit-ui/hooks/useAgents'
import { usePermissions } from '@rocketflare/kit-ui/hooks/usePermissions'
import {
  EDGE_TABLE,
  STACK_BODY,
  STACK_CELL,
  STACK_END,
  STACK_HEAD,
  STACK_HIDE,
  STACK_LEAD,
  STACK_ROW,
  STACK_TABLE,
} from '@rocketflare/kit-ui/styles/stacked-table'
import type { AgentInfo, AgentStats } from '@rocketflare/shared/ai/agents'
import { type ComponentType, Suspense, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { formFor } from './forms'

export const STATS_DAYS = 30
/** The runs tab. `/agents/runs` leads here too. */
export const RUNS_PATH = '/agents?view=runs'

interface AgentsSection {
  id: string
  label: string
  guard: { action: Actions; subject: Subjects }
  panel: ComponentType
}

export default function AgentsPage() {
  const navigate = useNavigate()
  const agents = useAgentList()
  const stats = useAgentStats(STATS_DAYS)
  const awaiting = useAwaitingInterruptCount()
  const { can } = usePermissions()
  const canRun = can('create', 'AgentRun')
  // The tabs a unit adds, for those who may do what its guard says.
  const sections = useUiExtensions('agents.sections') as AgentsSection[]
  const [running, setRunning] = useState<AgentInfo | null>(null)

  const items = agents.data?.items ?? []
  const titleOf = (key: string) => items.find(a => a.key === key)?.title ?? key
  const statsOf = (key: string) => stats.data?.items.find(s => s.agentKey === key)
  // A column of nothing but "—" says nothing: tokens and cost show once any agent has some
  // (a deployment whose model reports no usage, or prices no call, never grows them).
  const statItems = stats.data?.items ?? []
  const columns = {
    tokens: statItems.some(s => s.tokens > 0),
    cost: statItems.some(s => s.costUsd > 0),
  }

  const overview = (
    <SectionPanel
      flush
      title={`Last ${STATS_DAYS} days`}
      description={`${metricWords(columns)} for each agent`}
    >
      {agents.isLoading ? (
        <div className="p-4">
          <SkeletonRows rows={4} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={CpuChipIcon} size="sm" message="No agents registered" />
      ) : (
        <div className="overflow-x-auto">
          <table className={`data-table ${STACK_TABLE} ${EDGE_TABLE}`} aria-label="Agents">
            <thead className={STACK_HEAD}>
              <tr>
                <th>Agent</th>
                <th>Last run</th>
                <th className="text-right">Runs</th>
                {columns.tokens && <th className="text-right">Tokens</th>}
                <th className="text-right">Avg time</th>
                {columns.cost && <th className="text-right">Cost</th>}
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className={STACK_BODY}>
              {items.map(agent => (
                <AgentRow
                  key={agent.key}
                  agent={agent}
                  stats={statsOf(agent.key)}
                  columns={columns}
                  loading={stats.isLoading}
                  onRun={canRun ? () => setRunning(agent) : undefined}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionPanel>
  )
  const tabs: TabConfig[] = [
    { id: 'agents', label: 'Agents', content: overview },
    {
      id: 'runs',
      label: 'Runs',
      content: (
        <div className={EDGE_TABLE}>
          <RunsTable titleOf={titleOf} />
        </div>
      ),
    },
    ...sections
      .filter(({ guard }) => can(guard.action, guard.subject))
      .map(({ id, label, panel: Panel }) => ({
        id,
        label,
        content: (
          <Suspense fallback={<SkeletonRows rows={6} />}>
            <Panel />
          </Suspense>
        ),
      })),
  ]

  return (
    <div className="space-y-4">
      <PageHeader
        title="Agents"
        description="What Echo's agents and background jobs have been doing, and what they cost."
        actions={
          (awaiting.data ?? 0) > 0 && (
            <Link to={`${RUNS_PATH}&awaiting=1`} className="btn btn-sm btn-warning">
              {awaiting.data} waiting on you
            </Link>
          )
        }
      />
      <URLTabs param="view" tabs={tabs} />

      <RunAgentModal
        agent={running}
        formFor={formFor}
        onClose={() => setRunning(null)}
        onStarted={run => {
          setRunning(null)
          navigate(`/agents/runs/${run.id}`)
        }}
      />
    </div>
  )
}

/** "Runs, tokens, time and cost" — only the metrics the table shows. */
function metricWords(columns: { tokens: boolean; cost: boolean }): string {
  const words = ['Runs', ...(columns.tokens ? ['tokens'] : []), 'average time']
  if (columns.cost) words.push('cost')
  return words.length === 2
    ? words.join(' and ')
    : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

/**
 * Whether a person can start this agent from the kit's pages: not one only its own unit's code
 * starts (`startedBy: 'unit'`), whose input a person's form cannot make.
 */
export function personStarts(agent: AgentInfo): boolean {
  return agent.startedBy !== 'unit'
}

/** Said where Run would be, for an agent only its own unit's code starts. */
export function StartsOnItsOwn({ className = '' }: { className?: string }) {
  return <span className={`text-xs text-muted ${className}`}>Starts on its own</span>
}

export function AgentBadges({ agent }: { agent: AgentInfo }) {
  return (
    <>
      {agent.exclusive && (
        <span
          className="badge badge-ghost badge-sm"
          title="Starting it while a run is still going opens that run instead of a second one"
        >
          One run at a time
        </span>
      )}
    </>
  )
}

function AgentRow({
  agent,
  stats,
  columns,
  loading,
  onRun,
}: {
  agent: AgentInfo
  stats: AgentStats | undefined
  columns: { tokens: boolean; cost: boolean }
  loading: boolean
  /** Absent when the person may not start agents: no Run then. */
  onRun: (() => void) | undefined
}) {
  const metric = (value: string) => (loading ? '…' : value)
  return (
    <tr data-agent-key={agent.key} className={`${LINK_ROW} ${STACK_ROW} sm:[&>td]:py-3`}>
      {/* Below `sm` the row stacks (`lib/stacked-table.ts`): the agent, then its last run and Run.
          The 30-day figures stay on the agent's own page, a tap away. */}
      <td className={`sm:min-w-[18rem] ${STACK_LEAD}`}>
        <div className="flex items-center gap-2 flex-wrap">
          {/* A real link: the agent's page is where its runs are. */}
          <Link to={`/agents/${agent.key}`} className={`font-medium link link-hover ${ROW_LINK}`}>
            {agent.title}
          </Link>
          <AgentBadges agent={agent} />
        </div>
        <p
          className="mt-0.5 text-xs text-secondary line-clamp-1 max-w-2xl"
          title={agent.description}
        >
          {agent.description}
        </p>
      </td>
      <td className={`whitespace-nowrap ${STACK_CELL}`}>
        {stats?.lastRun ? (
          <Link
            to={`/agents/runs/${stats.lastRun.id}`}
            className={`inline-flex items-center gap-2 link link-hover ${ABOVE_ROW}`}
            aria-label={`Last run of ${agent.title}`}
          >
            <RunStatusBadge status={stats.lastRun.status} />
            <span className="text-xs text-secondary">{timeAgo(stats.lastRun.createdAt)}</span>
          </Link>
        ) : (
          <span className="text-xs text-muted">{loading ? '…' : 'never run'}</span>
        )}
      </td>
      <td className={`text-right tabular-nums whitespace-nowrap ${STACK_HIDE}`}>
        {metric(stats ? runsSummary(stats) : '—')}
      </td>
      {columns.tokens && (
        <td className={`text-right tabular-nums ${STACK_HIDE}`}>
          {metric(stats ? formatTokens(stats.tokens) : '—')}
        </td>
      )}
      <td className={`text-right tabular-nums ${STACK_HIDE}`}>
        {metric(stats ? formatAvgDuration(stats) : '—')}
      </td>
      {columns.cost && (
        <td className={`text-right tabular-nums ${STACK_HIDE}`}>
          {metric(stats ? formatUsd(stats.costUsd) : '—')}
        </td>
      )}
      <td className={`text-right ${STACK_END}`}>
        {!personStarts(agent) ? (
          <StartsOnItsOwn className="whitespace-nowrap" />
        ) : (
          onRun && (
            <button
              type="button"
              className={`btn btn-primary btn-xs gap-1 ${ABOVE_ROW}`}
              onClick={onRun}
              aria-label={`Run ${agent.title}`}
            >
              <PlayIcon className="w-3.5 h-3.5" />
              Run
            </button>
          )
        )}
      </td>
    </tr>
  )
}
