/** The two fields of a ready-made app: which service it is for, and what of it is posted. */
import { FieldError } from '@rocketflare/kit-sdk/ui-kit'
import { APP_SERVICES, type AppService } from '@rocketflare/shared/apps/services'
import { useId } from 'react'
import { SERVICE_CHOICES } from './services'

const ROW = 'flex items-start gap-2 text-sm pointer-coarse:min-h-11'

export function ServiceChoice({
  chosen,
  onChoose,
}: {
  chosen: AppService | null
  onChoose: (service: AppService | null) => void
}) {
  const id = useId()
  return (
    <fieldset className="space-y-2">
      <legend className="pb-1 font-medium text-sm">What is it for?</legend>
      {SERVICE_CHOICES.map(({ service, label, posts }) => {
        const key = service ?? 'other'
        return (
          <div key={key} className={ROW}>
            <input
              type="radio"
              className="radio radio-sm mt-0.5"
              id={`${id}-${key}`}
              name={id}
              checked={chosen === service}
              aria-describedby={`${id}-${key}-posts`}
              onChange={() => onChoose(service)}
            />
            <div>
              <label htmlFor={`${id}-${key}`} className="font-medium">
                {label}
              </label>
              <p id={`${id}-${key}-posts`} className="text-muted text-xs">
                {posts}
              </p>
            </div>
          </div>
        )
      })}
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
      <legend className="pb-1 font-medium text-sm">What it posts</legend>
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
      {changing && <p className="text-sm">{name} must be sending these too.</p>}
      <FieldError message={error} />
    </fieldset>
  )
}
