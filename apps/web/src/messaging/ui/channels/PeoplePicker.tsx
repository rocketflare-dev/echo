import { XMarkIcon } from '@heroicons/react/24/outline'
import { SearchInput, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import type { Person } from '@rocketflare/shared/channels/index'
import { useState } from 'react'
import { PersonAvatar } from '../people/PersonAvatar'
import { usePeople } from './hooks/useChannels'
import { avatarOf, personName } from './names'

/** Choose people of this workspace: search, tick, and see who is chosen. */
export function PeoplePicker({
  label,
  chosen,
  onChange,
  max,
  exclude,
}: {
  label: string
  chosen: Person[]
  onChange: (people: Person[]) => void
  max: number
  /** People already there, who are not offered. */
  exclude?: ReadonlySet<string>
}) {
  const [q, setQ] = useState('')
  const people = usePeople(q)
  const chosenIds = new Set(chosen.map(p => p.id))
  const offered = (people.data?.items ?? []).filter(p => !exclude?.has(p.id))
  const full = chosen.length >= max
  const toggle = (person: Person) =>
    onChange(
      chosenIds.has(person.id) ? chosen.filter(p => p.id !== person.id) : [...chosen, person]
    )

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      {chosen.length > 0 && (
        <ul aria-label="Chosen" className="flex flex-wrap gap-1">
          {chosen.map(p => (
            <li key={p.id}>
              <button
                type="button"
                className="btn btn-xs gap-1 pointer-coarse:min-h-11"
                onClick={() => toggle(p)}
                aria-label={`Take out ${personName(p)}`}
              >
                {personName(p)}
                <XMarkIcon aria-hidden="true" className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <SearchInput
        value={q}
        onChange={setQ}
        size="sm"
        placeholder="Search people…"
        aria-label="Search people"
      />
      {people.isPending ? (
        <SkeletonRows />
      ) : people.isError ? (
        <p role="alert" className="text-sm">
          {people.error.message}
        </p>
      ) : offered.length === 0 ? (
        <p className="text-sm text-muted">Nobody to add.</p>
      ) : (
        <ul className="max-h-64 overflow-y-auto">
          {offered.map(p => (
            <li key={p.id}>
              <label className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-base-200 pointer-coarse:min-h-11">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={chosenIds.has(p.id)}
                  disabled={full && !chosenIds.has(p.id)}
                  onChange={() => toggle(p)}
                />
                <PersonAvatar person={avatarOf(p)} size="sm" />
                <span className="min-w-0 flex-1 truncate">{personName(p)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {full && <p className="text-xs text-muted">That is the most you can add at once.</p>}
    </fieldset>
  )
}
