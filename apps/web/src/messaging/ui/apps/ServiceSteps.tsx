/** Where to paste a ready-made app's address, in its service's own words. */
import { APP_SERVICES, type AppService } from '@rocketflare/shared/apps/services'
import type { ReactNode } from 'react'
import { eventLabels } from './services'

/** What GitHub calls each event under "Let me select individual events". */
const GITHUB_BOXES: Record<string, string> = {
  pull_requests: 'Pull requests',
  issues: 'Issues',
  releases: 'Releases',
  deployments: 'Deployment statuses',
  failed_checks: 'Workflow runs',
  all_checks: 'Workflow runs',
}

const Said = ({ children }: { children: ReactNode }) => (
  <strong className="font-semibold">{children}</strong>
)

function steps(service: AppService, events: readonly string[]): ReactNode[] {
  if (service === 'github')
    return [
      <>
        In the repository’s or organisation’s <Said>Settings → Webhooks</Said>, choose{' '}
        <Said>Add webhook</Said>.
      </>,
      <>
        Paste the address into <Said>Payload URL</Said>.
      </>,
      <>
        Set <Said>Content type</Said> to <Said>application/json</Said>. Leave <Said>Secret</Said>{' '}
        empty.
      </>,
      <>
        Choose <Said>Let me select individual events</Said> and tick{' '}
        <Said>{[...new Set(events.flatMap(id => GITHUB_BOXES[id] ?? []))].join(', ')}</Said>.
      </>,
      <>
        Choose <Said>Add webhook</Said>.
      </>,
    ]
  return [
    <>
      In Linear, open <Said>Settings → Administration → API</Said>. Only a Linear admin can.
    </>,
    <>
      Choose <Said>New webhook</Said> and paste the address as its URL.
    </>,
    <>
      Tick <Said>{eventLabels(service, events).join(', ')}</Said>.
    </>,
    <>Save it.</>,
  ]
}

export function ServiceSteps({
  service,
  events,
}: {
  service: AppService
  events: readonly string[]
}) {
  return (
    <ol
      aria-label={`Setting up ${APP_SERVICES[service].name}`}
      className="list-decimal space-y-1 pl-5 text-sm"
    >
      {steps(service, events).map((step, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the steps do not move
        <li key={i}>{step}</li>
      ))}
    </ol>
  )
}
