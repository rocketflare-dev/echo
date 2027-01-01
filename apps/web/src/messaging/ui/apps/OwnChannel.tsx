/** "Create a channel for it", in the form that adds an app: the channel is made with the app, or neither is. */
import {
  ADD_MEMBERS_MAX,
  channelNameSchema,
  type newChannelSchema,
  type Person,
} from '@rocketflare/shared/channels/index'
import { useState } from 'react'
import type { z } from 'zod'
import { ChannelKindField, ChannelNameField } from '../channels/ChannelFields'
import { PeoplePicker } from '../channels/PeoplePicker'

type Kind = 'public' | 'private'

/** What the form holds of it. Until a name is typed in, the channel's follows the app's. */
export function useOwnChannel(appName: string) {
  const [wanted, setWanted] = useState(false)
  const [typed, setTyped] = useState<string>()
  const [kind, setKind] = useState<Kind>('public')
  const [people, setPeople] = useState<Person[]>([])
  const name = typed ?? channelNameSchema.safeParse(appName).data ?? ''
  const asked: z.input<typeof newChannelSchema> | undefined = wanted
    ? { name, kind, userIds: people.map(one => one.id) }
    : undefined
  return { wanted, setWanted, name, setTyped, kind, setKind, people, setPeople, asked }
}

export function OwnChannel({
  channel,
  error,
  onChange,
}: {
  channel: ReturnType<typeof useOwnChannel>
  /** What is wrong with its name. */
  error?: string
  /** Something in it changed: what was refused may no longer be. */
  onChange: () => void
}) {
  return (
    <div className="space-y-3">
      <label className="flex items-start gap-2 text-sm pointer-coarse:min-h-11">
        <input
          type="checkbox"
          aria-label="Create a channel for it"
          className="checkbox checkbox-sm"
          checked={channel.wanted}
          onChange={e => {
            channel.setWanted(e.target.checked)
            onChange()
          }}
        />
        <span>
          Create a channel for it
          <span className="block text-muted">It is made with the app, and you are in it.</span>
        </span>
      </label>
      {channel.wanted && (
        <div className="max-w-md space-y-4 pl-6">
          <ChannelNameField
            label="Channel name"
            value={channel.name}
            error={error}
            onChange={name => {
              channel.setTyped(name)
              onChange()
            }}
          />
          <ChannelKindField
            kinds={['public', 'private']}
            value={channel.kind}
            onChange={kind => {
              channel.setKind(kind)
              onChange()
            }}
          />
          <PeoplePicker
            label="Add people (optional)"
            chosen={channel.people}
            onChange={channel.setPeople}
            max={ADD_MEMBERS_MAX}
          />
        </div>
      )}
      <p className="pt-1 font-medium text-sm">
        {channel.wanted ? 'Other channels (optional)' : 'Or choose channels'}
      </p>
    </div>
  )
}
