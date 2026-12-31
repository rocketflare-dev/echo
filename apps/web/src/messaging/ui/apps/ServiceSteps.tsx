/** Where to paste a ready-made app's address, in its service's own words. */
import { APP_SERVICES, type AppService } from '@rocketflare/shared/apps/services'
import type { ReactNode } from 'react'
import { boxesFor } from './services'

const Said = ({ children }: { children: ReactNode }) => (
  <strong className="font-semibold">{children}</strong>
)

function steps(service: AppService, events: readonly string[]): ReactNode[] {
  // Echo sets Fling's webhook up itself.
  if (service === 'fling') return []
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
        <Said>{boxesFor(service, events)}</Said>.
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
      Tick <Said>{boxesFor(service, events)}</Said>.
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
  const all = steps(service, events)
  if (all.length === 0) return null
  return (
    <ol
      aria-label={`Setting up ${APP_SERVICES[service].name}`}
      className="list-decimal space-y-1 pl-5 text-sm"
    >
      {all.map((step, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the steps do not move
        <li key={i}>{step}</li>
      ))}
    </ol>
  )
}
