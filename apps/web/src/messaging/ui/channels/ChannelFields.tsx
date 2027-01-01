/** What every new channel is asked: its name, and who can see it. */
import { FieldError } from '@rocketflare/kit-sdk/ui-kit'
import { useId } from 'react'

const CHANNEL_KINDS = [
  { value: 'public', label: 'Public', hint: 'Anyone in the workspace can find and read it.' },
  { value: 'private', label: 'Private', hint: 'Only the people added can see that it exists.' },
  { value: 'community', label: 'Community', hint: 'Anyone on the internet can join.' },
] as const
export type ChannelKindChoice = (typeof CHANNEL_KINDS)[number]['value']

export function ChannelNameField({
  label = 'Name',
  value,
  error,
  autoFocus,
  onChange,
}: {
  label?: string
  value: string
  error?: string
  autoFocus?: boolean
  onChange: (name: string) => void
}) {
  const id = useId()
  return (
    <>
      <label className="block text-sm font-medium">
        {label}
        <input
          className="input input-bordered input-sm mt-1 block w-full pointer-coarse:min-h-11"
          value={value}
          // biome-ignore lint/a11y/noAutofocus: the person asked for this form
          autoFocus={autoFocus}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? id : undefined}
          onChange={e => onChange(e.target.value)}
        />
      </label>
      <FieldError id={id} message={error} />
    </>
  )
}

export function ChannelKindField<Kind extends ChannelKindChoice>({
  kinds,
  value,
  onChange,
}: {
  /** Those offered. */
  kinds: readonly Kind[]
  value: Kind
  onChange: (kind: Kind) => void
}) {
  const name = useId()
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">Who can see it</legend>
      {kinds.map(kind => {
        const option = CHANNEL_KINDS.find(one => one.value === kind)
        return (
          <label key={kind} className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name={name}
              className="radio radio-sm"
              checked={value === kind}
              onChange={() => onChange(kind)}
              aria-label={option?.label}
            />
            <span>
              <span className="font-medium">{option?.label}</span>
              <span className="block text-muted">{option?.hint}</span>
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}
