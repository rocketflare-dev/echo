/** The two fields of a ready-made app: which service it is for, and what of it is posted. */
import { FieldError } from '@rocketflare/kit-sdk/ui-kit'
import { APP_SERVICES, type AppService } from '@rocketflare/shared/apps/services'
import { useId } from 'react'
import { boxesFor, SERVICE_CHOICES } from './services'

export function ServiceChoice({
  chosen,
  onChoose,
}: {
  chosen: AppService | null
  onChoose: (service: AppService | null) => void
}) {
  const id = useId()
  return (
    <fieldset>
      <legend className="pb-2 font-medium text-base-content text-sm">What is it for?</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {SERVICE_CHOICES.map(({ service, label, posts }) => {
          const key = service ?? 'other'
          return (
            <label
              key={key}
              className="flex cursor-pointer items-start gap-2 rounded-lg border border-[color:var(--border-subtle)] bg-[color:var(--surface-panel)] p-3 has-checked:border-primary"
            >
              <input
                type="radio"
                className="radio radio-sm mt-0.5"
                name={id}
                checked={chosen === service}
                aria-label={label}
                aria-describedby={`${id}-${key}-posts`}
                onChange={() => onChoose(service)}
              />
              <span className="min-w-0">
                <span className="block font-medium text-base-content">{label}</span>
                <span id={`${id}-${key}-posts`} className="block text-muted text-xs">
                  {posts}
                </span>
              </span>
            </label>
          )
        })}
      </div>
      <p className="pt-2 text-muted text-xs">
        For a fling’s updates, open the fling and choose Post updates.
      </p>
    </fieldset>
  )
}

export function EventChoices({
  service,
  chosen,
  onChoose,
  error,
  changing = false,
}: {
  service: AppService
  chosen: string[]
  onChoose: (events: string[]) => void
  error?: string
  /** Of an app that is there already: its service was told what to send when it was set up. */
  changing?: boolean
}) {
  const { name, events } = APP_SERVICES[service]
  return (
    <fieldset className="space-y-1">
      <legend className="pb-1 font-medium text-base-content text-sm">What it posts</legend>
      <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
        {events.map(event => (
          <label key={event.id} className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
            <input
              type="checkbox"
              className="checkbox checkbox-sm"
              checked={chosen.includes(event.id)}
              onChange={e =>
                onChoose(
                  events
                    .map(one => one.id)
                    .filter(id => (id === event.id ? e.target.checked : chosen.includes(id)))
                )
              }
            />
            {event.label}
          </label>
        ))}
      </div>
      {changing && service === 'fling' && (
        <p className="text-muted text-xs">
          Fling sends what was chosen when this was added. To get more, remove it on the fling and
          add it again.
        </p>
      )}
      {changing && service !== 'fling' && chosen.length > 0 && (
        <p className="text-muted text-xs">
          In {name}’s webhook, tick <strong>{boxesFor(service, chosen)}</strong>
          {service === 'github' && chosen.includes('deployments') && ' (not “Deployments”)'}.
        </p>
      )}
      <FieldError message={error} />
    </fieldset>
  )
}
