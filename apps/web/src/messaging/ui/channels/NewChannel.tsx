import { ApiError, FieldError, fieldErrorFor } from '@rocketflare/kit-sdk/ui-kit'
import {
  ADD_MEMBERS_MAX,
  createChannelSchema,
  type Person,
} from '@rocketflare/shared/channels/index'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { ColumnHeader } from './ColumnHeader'
import { useCreateChannel } from './hooks/useChannels'
import { PeoplePicker } from './PeoplePicker'

const KINDS = [
  { value: 'public', label: 'Public', hint: 'Anyone in the workspace can find and read it.' },
  { value: 'private', label: 'Private', hint: 'Only the people added can see that it exists.' },
] as const

export function NewChannel() {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<'public' | 'private'>('public')
  const [people, setPeople] = useState<Person[]>([])
  const [invalid, setInvalid] = useState<string>()
  const create = useCreateChannel()
  const navigate = useNavigate()
  const refusal =
    create.error instanceof ApiError && create.error.code === 'channel_name_taken'
      ? 'A public channel already has that name'
      : undefined
  const nameError = invalid ?? refusal

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const parsed = createChannelSchema.safeParse({ kind, name, userIds: people.map(p => p.id) })
    if (!parsed.success) {
      setInvalid(fieldErrorFor(parsed.error.issues, 'name') ?? 'Check the form')
      return
    }
    setInvalid(undefined)
    create.mutate(parsed.data, { onSuccess: channel => navigate(`/channels/${channel.id}`) })
  }

  return (
    <>
      <ColumnHeader>
        <h1 className="text-base font-semibold">Create channel</h1>
      </ColumnHeader>
      <form className="min-h-0 flex-1 overflow-y-auto p-4" onSubmit={submit} noValidate>
        <div className="max-w-md space-y-4">
          <label className="block text-sm font-medium">
            Name
            <input
              className="input input-bordered input-sm mt-1 block w-full pointer-coarse:min-h-11"
              value={name}
              // biome-ignore lint/a11y/noAutofocus: the person asked for this form
              autoFocus
              autoComplete="off"
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? 'channel-name-error' : undefined}
              onChange={e => {
                setName(e.target.value)
                setInvalid(undefined)
                create.reset()
              }}
            />
          </label>
          <FieldError id="channel-name-error" message={nameError} />
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Who can see it</legend>
            {KINDS.map(option => (
              <label key={option.value} className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="kind"
                  className="radio radio-sm"
                  checked={kind === option.value}
                  onChange={() => setKind(option.value)}
                  aria-label={option.label}
                />
                <span>
                  <span className="font-medium">{option.label}</span>
                  <span className="block text-muted">{option.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <PeoplePicker
            label="Add people (optional)"
            chosen={people}
            onChange={setPeople}
            max={ADD_MEMBERS_MAX}
          />
          {create.error && !refusal && (
            <p role="alert" className="text-sm text-error">
              {create.error.message}
            </p>
          )}
          <button
            type="submit"
            className="btn btn-primary btn-sm pointer-coarse:min-h-11"
            disabled={create.isPending}
          >
            Create channel
          </button>
        </div>
      </form>
    </>
  )
}
