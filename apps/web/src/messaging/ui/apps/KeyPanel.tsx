/** A new key and the addresses that go with it, shown once. Held by the screen alone, never in the query cache. */
import { ClipboardIcon } from '@heroicons/react/24/outline'
import type { AppKey } from '@rocketflare/shared/apps/index'
import { APP_SERVICES } from '@rocketflare/shared/apps/services'
import { useEffect, useRef, useState } from 'react'
import { ServiceSteps } from './ServiceSteps'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

/** A post to try it with. An app with several channels has to say which. */
export function curlLine({ app, key, url }: AppKey) {
  const many = app.channels.length + app.elsewhere.length > 1
  const channel = many ? app.channels[0]?.id : undefined
  const body = JSON.stringify({ ...(channel && { channel }), text: 'Hello' })
  return [
    `curl -X POST '${url.replace(/\/+$/, '')}/api/hooks/messaging/apps/v1/messages'`,
    `-H 'Authorization: Bearer ${key}'`,
    `-H 'Content-Type: application/json'`,
    `-d '${body}'`,
  ].join(' ')
}

function Copied({ label, what, value }: { label: string; what: string; value: string }) {
  const [said, setSaid] = useState('')
  const copy = () =>
    navigator.clipboard.writeText(value).then(
      () => setSaid('Copied.'),
      () => setSaid('Not copied. Select it and copy it.')
    )
  return (
    <div className="space-y-1">
      <p className="font-medium text-sm">{label}</p>
      <p className="select-all break-all font-mono text-xs">{value}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={`${BUTTON} gap-1`} onClick={copy}>
          <ClipboardIcon aria-hidden="true" className="size-4" />
          Copy {what}
        </button>
        <p role="status" className="text-sm">
          {said}
        </p>
      </div>
    </div>
  )
}

export function KeyPanel({ made, onDone }: { made: AppKey; onDone: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const { service, events, name } = made.app
  const ready = service && made.serviceUrl ? { service, url: made.serviceUrl } : null
  const title = ready ? `Set up ${name}` : `Key for ${name}`
  const rest = (
    <>
      <Copied label="Key" what="key" value={made.key} />
      <Copied label="Echo’s address" what="Echo’s address" value={made.url} />
      <Copied
        label="Slack-style address (use it where a Slack webhook address is asked for)"
        what="Slack-style address"
        value={made.slackUrl}
      />
      <Copied label="To try it" what="curl line" value={curlLine(made)} />
    </>
  )
  return (
    <section
      aria-label={title}
      className="space-y-3 rounded-lg border border-[color:var(--border-subtle)] p-3"
    >
      <div>
        <h3 ref={heading} tabIndex={-1} className="font-semibold outline-none">
          {title}
        </h3>
        <p className="text-sm">
          {ready
            ? 'Copy this address now. It is shown once, and it works like a password: anyone who has it can post.'
            : 'Copy these now. They are shown once.'}
        </p>
      </div>
      {ready ? (
        <>
          <Copied
            label={`Address for ${APP_SERVICES[ready.service].name}`}
            what="address"
            value={ready.url}
          />
          <ServiceSteps service={ready.service} events={events} />
          <details>
            <summary className="cursor-pointer text-sm pointer-coarse:min-h-11">
              For something else
            </summary>
            <div className="space-y-3 pt-2">{rest}</div>
          </details>
        </>
      ) : (
        rest
      )}
      <button type="button" className={`${BUTTON} btn-primary`} onClick={onDone}>
        Done
      </button>
    </section>
  )
}
