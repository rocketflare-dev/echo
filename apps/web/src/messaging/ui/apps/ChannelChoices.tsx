/** Channels to choose from: the ones the reader is in, and the public ones found by name. */
import { SearchInput, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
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

/** The channels to choose from. `forApps`: only those the reader may add an app to, as the server's `mayAddApps` has it. */
function useChoices(words: string, forApps: boolean): Choice[] {
  const { user, tenant } = useAuth()
  const runs = tenant?.role === 'owner' || tenant?.role === 'admin'
  const mayAdd = (one: Channel) =>
    one.kind === 'public'
      ? runs || (one.community === true && one.createdByUserId === user?.id)
      : one.isMember && (runs || one.canRemoveMembers)
  const own = useChannelList().data?.items ?? []
  const found = useBrowseChannels(words, 1).data?.items ?? []
  const q = words.trim().toLowerCase()
  const mine: Choice[] = own.flatMap(one =>
    one.kind === 'dm' || !one.name?.toLowerCase().includes(q) || (forApps && !mayAdd(one))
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
    // The last answer is shown until the next one comes, so it is narrowed here too: a row must not move under a click.
    .filter(one => one.name.toLowerCase().includes(q) && !own.some(held => held.id === one.id))
    // One the reader is not in: of those, only who runs the workspace may add to it.
    .filter(() => !forApps || runs)
    .map(one => ({
      id: one.id,
      name: one.name,
      kind: 'public',
      pictureUrl: one.pictureUrl,
      outsiders: one.community === true,
    }))
  return [...mine, ...others].sort((a, b) => a.name.localeCompare(b.name))
}

/** Whether there is any channel the reader may add an app to; undefined until that is known. */
export function useHasAppChannel(): boolean | undefined {
  const own = useChannelList()
  const found = useBrowseChannels('', 1)
  const any = useChoices('', true).length > 0
  return own.isPending || found.isPending ? undefined : any
}

export function ChannelChoices({
  chosen,
  onChoose,
  keep = [],
  disabled = false,
  forApps = false,
}: {
  chosen: readonly Choice[]
  onChoose: (channel: Choice, on: boolean) => void
  /** In sight whether chosen or not: those it had when the dialog opened. */
  keep?: readonly Choice[]
  disabled?: boolean
  /** Only the channels the reader may add an app to. */
  forApps?: boolean
}) {
  const [words, setWords] = useState('')
  // What is chosen stays in sight, whatever is searched for.
  const all = [...keep, ...chosen, ...useChoices(words, forApps)]
  const shown = all.filter((one, i) => all.findIndex(same => same.id === one.id) === i)
  return (
    <div className="space-y-2">
      <SearchInput value={words} onChange={setWords} placeholder="Find a channel" />
      {shown.length === 0 ? (
        <p className="h-48 text-muted text-sm">No channel found.</p>
      ) : (
        <ul
          aria-label="Channels"
          className="h-48 overflow-y-auto rounded-lg border border-[color:var(--border-subtle)] bg-[color:var(--surface-panel)] px-3 py-1"
        >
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
