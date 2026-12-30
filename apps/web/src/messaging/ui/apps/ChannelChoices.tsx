/** Channels to choose from: the ones the reader is in, and the public ones found by name. */
import { SearchInput } from '@rocketflare/kit-sdk/ui-kit'
import { useState } from 'react'
import { ChannelIcon } from '../channels/ChannelIcon'
import { useBrowseChannels, useChannelList } from '../channels/hooks/useChannels'

export interface Choice {
  id: string
  name: string
  kind: 'public' | 'private'
  pictureUrl?: string
  /** People from outside the workspace read it. */
  outsiders: boolean
}

function useChoices(words: string): Choice[] {
  const own = useChannelList().data?.items ?? []
  const found = useBrowseChannels(words, 1).data?.items ?? []
  const q = words.trim().toLowerCase()
  const mine: Choice[] = own.flatMap(one =>
    one.kind === 'dm' || !one.name?.toLowerCase().includes(q)
      ? []
      : [
          {
            id: one.id,
            name: one.name,
            kind: one.kind,
            pictureUrl: one.pictureUrl,
            outsiders: one.community === true || !!one.guestIds?.length,
          },
        ]
  )
  const others: Choice[] = found
    .filter(one => !own.some(held => held.id === one.id))
    .map(one => ({
      id: one.id,
      name: one.name,
      kind: 'public',
      pictureUrl: one.pictureUrl,
      outsiders: one.community === true,
    }))
  return [...mine, ...others].sort((a, b) => a.name.localeCompare(b.name))
}

export function ChannelChoices({
  chosen,
  onChoose,
  leaveOut = [],
  disabled = false,
}: {
  chosen: readonly Choice[]
  onChoose: (channel: Choice, on: boolean) => void
  leaveOut?: readonly string[]
  disabled?: boolean
}) {
  const [words, setWords] = useState('')
  const choices = useChoices(words).filter(one => !leaveOut.includes(one.id))
  // What is chosen stays in sight, whatever is searched for.
  const shown = [...chosen, ...choices.filter(one => !chosen.some(held => held.id === one.id))]
  return (
    <div className="space-y-2">
      <SearchInput value={words} onChange={setWords} placeholder="Find a channel" />
      {shown.length === 0 ? (
        <p className="text-muted text-sm">No channel found.</p>
      ) : (
        <ul aria-label="Channels" className="max-h-48 overflow-y-auto">
          {shown.map(one => (
            <li key={one.id}>
              <label className="flex items-center gap-2 py-1 text-sm pointer-coarse:min-h-11">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  disabled={disabled}
                  checked={chosen.some(held => held.id === one.id)}
                  onChange={e => onChoose(one, e.target.checked)}
                />
                <ChannelIcon kind={one.kind} pictureUrl={one.pictureUrl} />
                <span className="min-w-0 truncate">{one.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
