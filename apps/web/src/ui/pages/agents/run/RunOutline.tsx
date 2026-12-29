/**
 * Somebody else's private run, as an owner or admin sees it (`outline` on the run): what it did and what it cost. The
 * server sends nothing of what was asked, read or answered, so there is nothing here to hide.
 */
import { LockClosedIcon } from '@heroicons/react/24/outline'
import {
  buildTimeline,
  humaniseToolName,
  selectWorkStats,
} from '@rocketflare/kit-ui/components/agents/timeline/timelineModel'
import { Row, Section } from '@rocketflare/kit-ui/components/chat/StatRows'
import { formatDateTime, formatDuration, runDuration } from '@rocketflare/kit-ui/display/format'
import { formatCost } from '@rocketflare/kit-ui/hooks/useAiUsage'
import type { AgentRunWithEvents } from '@rocketflare/shared/ai/agents'

const calls = (made: number, failed: number, ms: number | null = null) =>
  [made, failed > 0 && `${failed} failed`, ms !== null && formatDuration(ms)]
    .filter(part => part !== false)
    .join(' · ')

export function RunOutline({ run }: { run: AgentRunWithEvents }) {
  const rows = buildTimeline(run.events)
  const stats = selectWorkStats(rows)
  const models = [
    ...new Set(rows.flatMap(row => (row.kind === 'tool' && row.model ? [row.name] : []))),
  ]
  const { usage } = run
  return (
    <div className="space-y-4 max-w-3xl">
      <p className="flex items-start gap-2 text-sm text-secondary">
        <LockClosedIcon className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        What was asked, read and answered is private to the person who asked.
      </p>
      <div className="surface-panel p-0 overflow-hidden">
        <Section title="This run">
          <Row label="Requested by" value={run.requestedBy?.name ?? 'A former member'} />
          <Row label="Requested" value={formatDateTime(run.createdAt)} />
          <Row label="Duration" value={runDuration(run) ?? '—'} />
          {models.length > 0 && <Row label="Model" value={models.join(', ')} />}
          <Row label="Model calls" value={calls(stats.modelCalls, stats.failedModelCalls)} />
          {usage && (
            <>
              <Row
                label="Tokens"
                value={`${usage.inputTokens.toLocaleString()} in · ${usage.outputTokens.toLocaleString()} out`}
              />
              <Row label="Cost" value={formatCost(usage.costMicrocents) ?? 'Not priced'} />
            </>
          )}
        </Section>
        <Section title="Tools">
          <Row label="Calls" value={String(stats.toolCalls)} />
          {stats.tools.map(tool => (
            <Row
              key={tool.name}
              label={humaniseToolName(tool.name)}
              value={calls(tool.calls, tool.failed, tool.totalMs)}
            />
          ))}
          {stats.loadedUnused.length > 0 && (
            <Row
              label="Loaded, not used"
              value={stats.loadedUnused.map(humaniseToolName).join(', ')}
            />
          )}
        </Section>
      </div>
    </div>
  )
}
