/**
 * An app's name, picture, channels and whether it may notify: to add one, or to change one. A new one starts with
 * what it is for: a ready-made service (GitHub, Linear) fills in a name and a picture, and has events to tick.
 */
import { FieldError, SettingToggle } from '@rocketflare/kit-sdk/ui-kit'
import {
  APP_CHANNELS_MAX,
  APP_NAME_MAX,
  type App,
  type AppKey,
  createAppSchema,
  updateAppSchema,
} from '@rocketflare/shared/apps/index'
import { APP_SERVICES, type AppService, firstEvents } from '@rocketflare/shared/apps/services'
import { type FormEvent, useId, useRef, useState } from 'react'
import { PersonAvatar } from '../people/PersonAvatar'
import { ChannelChoices, type Choice } from './ChannelChoices'
import { ChannelNotes } from './notes'
import { appPicture, PICTURE_ACCEPT } from './picture'
import { EventChoices, ServiceChoice } from './ServiceFields'
import { servicePicture, servicePictureUrl } from './services'
import { appCalls, useChange } from './useApps'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

type Errors = Partial<Record<'name' | 'channelIds' | 'events', string>>

interface AppFormProps {
  /** Being changed. Absent: a new one, and its key comes back in `onDone`. */
  app?: App
  /** A new one for this channel alone. Absent: the channels are chosen here. */
  channel?: { id: string; privately: boolean; outsiders: boolean }
  onDone: (made?: AppKey) => void
  onCancel: () => void
}

export function AppForm({ app, channel, onDone, onCancel }: AppFormProps) {
  const id = useId()
  const change = useChange()
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(app?.name ?? '')
  const [service, setService] = useState<AppService | null>(app?.service ?? null)
  const [events, setEvents] = useState<string[]>(app?.events ?? [])
  /** `undefined`: as it was, or for a new one of a service that service's mark. `null`: taken away. */
  const [picture, setPicture] = useState<string | null>()
  const [pictureProblem, setPictureProblem] = useState<string>()
  const [chosen, setChosen] = useState<Choice[]>([])
  const [mayNotify, setMayNotify] = useState(app?.mayNotify ?? false)
  const [errors, setErrors] = useState<Errors>({})

  const ownMark = !app && service ? servicePictureUrl(service) : null
  const src =
    picture === undefined
      ? (app?.pictureUrl ?? ownMark)
      : picture === null
        ? null
        : `data:image/png;base64,${picture}`

  const chooseService = (next: AppService | null) => {
    // A name the person typed stays theirs.
    if (name === '' || (service && name === APP_SERVICES[service].name))
      setName(next ? APP_SERVICES[next].name : '')
    setService(next)
    setEvents(next ? firstEvents(next) : [])
    setErrors({})
  }

  const choose = async (file: File | undefined) => {
    if (!file) return
    const made = await appPicture(file)
    setPictureProblem('problem' in made ? made.problem : undefined)
    if ('data' in made) setPicture(made.data)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const fields = {
      name,
      mayNotify,
      ...(picture !== undefined && (app || picture) && { picture }),
      ...(service && { events }),
    }
    const parsed = app
      ? updateAppSchema.safeParse(fields)
      : createAppSchema.safeParse({
          ...fields,
          ...(service && { service }),
          channelIds: channel ? [channel.id] : chosen.map(one => one.id),
        })
    if (!parsed.success) {
      const of = (field: string) => parsed.error.issues.find(i => i.path[0] === field)?.message
      setErrors({ name: of('name'), channelIds: of('channelIds'), events: of('events') })
      return
    }
    setErrors({})
    if (app) {
      if (await change.run(() => appCalls.update(app.id, updateAppSchema.parse(fields)))) onDone()
      return
    }
    const made = await change.run(async () => {
      const mark = service && picture === undefined ? await servicePicture(service) : undefined
      return appCalls.create(
        createAppSchema.parse({ ...parsed.data, ...(mark && { picture: mark }) })
      )
    })
    if (made) onDone(made.value)
  }

  return (
    <form
      className="space-y-4"
      aria-label={app ? `Change ${app.name}` : 'Add an app'}
      onSubmit={submit}
      noValidate
    >
      {!app && <ServiceChoice chosen={service} onChoose={chooseService} />}
      <div>
        <label className="block font-medium text-sm">
          Name
          <input
            className="input input-sm mt-1 block w-full max-w-sm pointer-coarse:min-h-11"
            value={name}
            maxLength={APP_NAME_MAX}
            autoComplete="off"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? `${id}-name` : undefined}
            onChange={e => setName(e.target.value)}
          />
        </label>
        <FieldError id={`${id}-name`} message={errors.name} />
      </div>
      <div className="space-y-1">
        <p className="font-medium text-sm">Picture (optional)</p>
        <div className="flex flex-wrap items-center gap-2">
          {src && (
            <PersonAvatar person={{ id: app?.id ?? 'new', name: name || '?', avatarUrl: src }} />
          )}
          <input
            ref={input}
            type="file"
            className="hidden"
            data-testid="app-picture"
            accept={PICTURE_ACCEPT}
            onChange={e => {
              void choose(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <button type="button" className={BUTTON} onClick={() => input.current?.click()}>
            {src ? 'Replace picture' : 'Choose picture'}
          </button>
          {src && (
            <button
              type="button"
              className={`${BUTTON} btn-ghost`}
              onClick={() => setPicture(null)}
            >
              Remove picture
            </button>
          )}
        </div>
        <FieldError message={pictureProblem} />
      </div>
      {service && (
        <EventChoices
          service={service}
          chosen={events}
          onChoose={setEvents}
          error={errors.events}
          changing={app !== undefined}
        />
      )}
      {!app && !channel && (
        <fieldset className="max-w-sm space-y-1">
          <legend className="font-medium text-sm">Channels it posts to</legend>
          <ChannelChoices
            chosen={chosen}
            onChoose={(one, on) =>
              setChosen(now =>
                on
                  ? [...now, one].slice(0, APP_CHANNELS_MAX)
                  : now.filter(held => held.id !== one.id)
              )
            }
          />
          <FieldError message={errors.channelIds} />
        </fieldset>
      )}
      {!app && (
        <ChannelNotes
          privately={channel ? channel.privately : chosen.some(one => one.kind === 'private')}
          outsiders={channel ? channel.outsiders : chosen.some(one => one.outsiders)}
        />
      )}
      <SettingToggle
        id={`${id}-notify`}
        label="May notify everyone in the channel"
        description="A post the app marks urgent counts as a mention of everyone there."
        checked={mayNotify}
        onChange={setMayNotify}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={`${BUTTON} btn-primary`} disabled={change.busy}>
          {app ? 'Save' : 'Add app'}
        </button>
        <button type="button" className={`${BUTTON} btn-ghost`} onClick={onCancel}>
          Cancel
        </button>
      </div>
      {change.error && (
        <p role="alert" className="text-error text-sm">
          {change.error}
        </p>
      )}
    </form>
  )
}
