/** One job that ran, and the steps it took when it is opened. */
import { ChevronRightIcon } from '@heroicons/react/24/outline'
import { formatDateTime, formatDuration, timeAgo } from '@rocketflare/kit-sdk/ui-kit'
import {
  type JobSteps,
  jobLabel,
  type BackgroundWork as Work,
} from '@rocketflare/shared/background-work/index'
import { useId, useState } from 'react'
import { useJobSteps } from './resource'

type Job = Work['items'][number]

const count = (n: number, word: string) => `${n === 0 ? 'No' : n} ${word}${n === 1 ? '' : 's'}`

function resultOf({ failed, later, decisions, facts }: Job): string {
  if (failed) return 'Failed'
  if (later) return 'Not read yet, will look again'
  if (decisions !== null) return `${count(decisions, 'decision')} suggested`
  return facts === null ? 'Done' : count(facts, 'fact')
}

const STEP_WORDS: Record<string, string> = {
  llm: 'Asked a model',
  embedding: 'Prepared text for search by meaning',
  retrieval: 'Searched',
}
const stepLabel = ({ kind, name }: JobSteps['steps'][number]) =>
  STEP_WORDS[kind] ?? name.charAt(0).toUpperCase() + name.slice(1)

function Steps({ id }: { id: string }) {
  const { data, error } = useJobSteps(id)
  if (error)
    return (
      <p role="alert" className="text-error">
        {error.message}
      </p>
    )
  if (!data) return <p className="text-muted">Loading…</p>
  if (!data.steps.length)
    return <p className="text-secondary">It called no model and searched nothing.</p>
  return (
    <>
      <ol aria-label="Steps" className="space-y-1">
        {data.steps.map(step => (
          <li
            key={step.id}
            className="flex flex-wrap items-baseline gap-x-3"
            style={{ paddingInlineStart: `${step.depth}rem` }}
          >
            <span>{stepLabel(step)}</span>
            {step.model && <span className="text-secondary">{step.model}</span>}
            {step.failed && <span className="text-error">Failed</span>}
            <span className="ml-auto whitespace-nowrap text-secondary tabular-nums">
              {step.inputTokens !== null &&
                `${(step.inputTokens + (step.outputTokens ?? 0)).toLocaleString()} tokens · `}
              {formatDuration(step.durationMs)}
            </span>
          </li>
        ))}
      </ol>
      {data.more && <p className="mt-2 text-secondary">Only the first steps are shown.</p>}
    </>
  )
}

export function JobRow({ job }: { job: Job }) {
  const [open, setOpen] = useState(false)
  const stepsId = useId()
  return (
    <>
      <tr>
        <td title={job.type}>
          <button
            type="button"
            className="flex items-center gap-2 text-left underline-offset-2 hover:underline"
            aria-expanded={open}
            aria-controls={open ? stepsId : undefined}
            onClick={() => setOpen(was => !was)}
          >
            <ChevronRightIcon
              aria-hidden="true"
              className={`h-3.5 w-3.5 shrink-0 ${open ? 'rotate-90' : ''}`}
            />
            {jobLabel(job.type)}
          </button>
        </td>
        <td className={job.about ? '' : 'text-muted'}>{job.about ?? 'Private'}</td>
        <td className={job.failed ? 'text-error' : 'text-secondary'}>{resultOf(job)}</td>
        <td className="whitespace-nowrap" title={formatDateTime(job.startedAt)}>
          {timeAgo(job.startedAt)}
        </td>
        <td className="whitespace-nowrap text-right tabular-nums">
          {formatDuration(job.durationMs)}
        </td>
      </tr>
      {open && (
        <tr id={stepsId}>
          <td colSpan={5} className="surface-inset py-3! pl-11! text-sm">
            <Steps id={job.id} />
          </td>
        </tr>
      )}
    </>
  )
}
