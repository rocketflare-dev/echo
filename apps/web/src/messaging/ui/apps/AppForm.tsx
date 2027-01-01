/**
 * All of an app in one form: its name, picture, events, channels and whether it may notify, to add one or to change
 * one. A new one starts with what it is for: a ready-made service (GitHub, Linear) fills in a name and a picture.
 */
import { FieldError, SettingToggle } from '@rocketflare/kit-sdk/ui-kit'
import {
  APP_CHANNELS_MAX,
  APP_NAME_MAX,
  type App,
  type AppKey,
  createAppSchema,
  type UpdateApp,
  updateAppSchema,
} from '@rocketflare/shared/apps/index'
import { APP_SERVICES, type AppService, firstEvents } from '@rocketflare/shared/apps/services'
import { useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useId, useRef, useState } from 'react'
import { PersonAvatar } from '../people/PersonAvatar'
import { channelKeys } from '../query-keys'
import { ChannelChoices, type Choice } from './ChannelChoices'
import { ChannelNotes } from './notes'
import { OwnChannel, useOwnChannel } from './OwnChannel'
import { appPicture, PICTURE_ACCEPT } from './picture'
import { EventChoices, ServiceChoice } from './ServiceFields'
import { servicePicture, servicePictureUrl } from './services'
import { appCalls, useChange } from './useApps'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'
const SMALL = 'btn btn-ghost btn-xs pointer-coarse:min-h-11'

type Errors = Partial<Record<'name' | 'channelIds' | 'events' | 'newChannel', string>>

/**
 * Its fields, then only the channels changed here: somebody else's change meanwhile stays. Tried again after a refusal,
 * it does what is left.
 */
async function save(
  app: App,
  fields: UpdateApp,
  { added, removed }: { added: readonly Choice[]; removed: readonly Choice[] }
) {
  await appCalls.update(app.id, fields)
  const isIn = (one: Choice) => app.channels.some(has => has.id === one.id)
  const toAdd = added.filter(one => !isIn(one))
  const add = async () => {
    for (const one of toAdd) await appCalls.addChannel(app.id, one.id)
  }
  // Added first, so that it is never in no channel, unless there is room for no more.
  const full = app.channels.length + app.elsewhere.length + toAdd.length > APP_CHANNELS_MAX
  if (!full) await add()
  for (const one of removed.filter(isIn)) await appCalls.removeChannel(app.id, one.id)
  if (full) await add()
}

interface AppFormProps {
  /** Whether its channels are changed here too. */
  pickChannels?: boolean
  /** Being changed. Absent: a new one, and its key comes back in `onDone`. */
  app?: App
  /** A new one for this channel alone. Absent: the channels are chosen here. */
  channel?: { id: string; privately: boolean; outsiders: boolean }
  onDone: (made?: AppKey) => void
  onCancel: () => void
}

export function AppForm({ app, channel, onDone, onCancel, pickChannels = true }: AppFormProps) {
  const id = useId()
  const change = useChange()
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(app?.name ?? '')
  const [service, setService] = useState<AppService | null>(app?.service ?? null)
  const [events, setEvents] = useState<string[]>(app?.events ?? [])
  /** `undefined`: as it was, or for a new one of a service that service's mark. `null`: taken away. */
  const [picture, setPicture] = useState<string | null>()
  const [pictureProblem, setPictureProblem] = useState<string>()
  const [held] = useState<Choice[]>(() =>
    (app?.channels ?? []).flatMap(one =>
      one.kind === 'dm' ? [] : [{ id: one.id, name: one.name, kind: one.kind, outsiders: false }]
    )
  )
  const [chosen, setChosen] = useState<Choice[]>(held)
  const added = chosen.filter(one => !held.some(had => had.id === one.id))
  const removed = held.filter(had => !chosen.some(one => one.id === had.id))
  const [mayNotify, setMayNotify] = useState(app?.mayNotify ?? false)
  const [errors, setErrors] = useState<Errors>({})
  const client = useQueryClient()
  const own = useOwnChannel(name)
  const nameTaken = change.code === 'channel_name_taken'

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
          ...(own.asked && { newChannel: own.asked }),
        })
    if (!parsed.success) {
      const of = (field: string) => parsed.error.issues.find(i => i.path[0] === field)?.message
      setErrors({
        name: of('name'),
        channelIds: of('channelIds'),
        events: of('events'),
        newChannel: of('newChannel'),
      })
      return
    }
    setErrors({})
    if (app) {
      if (await change.run(() => save(app, updateAppSchema.parse(fields), { added, removed })))
        onDone()
      return
    }
    const made = await change.run(async () => {
      const mark = service && picture === undefined ? await servicePicture(service) : undefined
      return appCalls.create(
        createAppSchema.parse({ ...parsed.data, ...(mark && { picture: mark }) })
      )
    })
    if (!made) return
    if (own.wanted) void client.invalidateQueries({ queryKey: channelKeys.all })
    onDone(made.value)
  }

  return (
    <form
      aria-label={app ? `Edit ${app.name}` : 'Add an app'}
      className="max-w-2xl space-y-6"
      onSubmit={submit}
      noValidate
    >
      {!app && <ServiceChoice chosen={service} onChoose={chooseService} />}
      <div className="flex items-start gap-3">
        <PersonAvatar
          person={{ id: app?.id ?? 'new', name: name || '?', avatarUrl: src ?? null }}
        />
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor={`${id}-name`} className="block font-medium text-base-content text-sm">
            Name
          </label>
          <input
            id={`${id}-name`}
            className="input input-sm block w-full pointer-coarse:min-h-11"
            value={name}
            maxLength={APP_NAME_MAX}
            autoComplete="off"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? `${id}-name-problem` : undefined}
            onChange={e => setName(e.target.value)}
          />
          <FieldError id={`${id}-name-problem`} message={errors.name} />
          <div className="-ml-2 flex flex-wrap">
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
            <button type="button" className={SMALL} onClick={() => input.current?.click()}>
              {src ? 'Replace picture' : 'Choose picture'}
            </button>
            {src && (
              <button type="button" className={SMALL} onClick={() => setPicture(null)}>
                Remove picture
              </button>
            )}
          </div>
          <FieldError message={pictureProblem} />
        </div>
      </div>
      {service ? (
        <EventChoices
          service={service}
          chosen={events}
          onChoose={setEvents}
          error={errors.events}
          changing={app !== undefined}
        />
      ) : (
        app && (
          <div className="space-y-1">
            <p className="font-medium text-base-content text-sm">What it posts</p>
            <p className="text-sm">Whatever it sends. Choose that where the messages come from.</p>
          </div>
        )
      )}
      {!channel && pickChannels && (
        <fieldset className="space-y-2">
          <legend className="pb-1 font-medium text-base-content text-sm">
            Channels it posts to
          </legend>
          {!app && (
            <OwnChannel
              channel={own}
              error={errors.newChannel ?? (nameTaken ? change.error : undefined)}
              onChange={() => {
                setErrors(({ name, events }) => ({ name, events }))
                change.reset()
              }}
            />
          )}
          <ChannelChoices
            chosen={chosen}
            keep={held}
            onChoose={(one, on) =>
              setChosen(now =>
                on ? [...now, one].slice(0, APP_CHANNELS_MAX) : now.filter(had => had.id !== one.id)
              )
            }
          />
          <FieldError message={errors.channelIds} />
          {removed.length > 0 && (
            <p className="text-sm">
              It can no longer post in {removed.map(one => one.name).join(', ')}. What it has posted
              there stays.
            </p>
          )}
        </fieldset>
      )}
      <ChannelNotes
        privately={
          channel
            ? channel.privately
            : added.some(one => one.kind === 'private') || own.asked?.kind === 'private'
        }
        outsiders={channel ? channel.outsiders : added.some(one => one.outsiders)}
      />
      <SettingToggle
        id={`${id}-notify`}
        label="May notify everyone in the channel"
        description="A post the app marks urgent counts as a mention of everyone there."
        checked={mayNotify}
        onChange={setMayNotify}
      />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={`${BUTTON} btn-primary`} disabled={change.busy}>
          {app ? 'Save' : 'Add app'}
        </button>
        <button type="button" className={`${BUTTON} btn-ghost`} onClick={onCancel}>
          Cancel
        </button>
      </div>
      {change.error && !nameTaken && (
        <p role="alert" className="text-error text-sm">
          {change.error}
        </p>
      )}
    </form>
  )
}
