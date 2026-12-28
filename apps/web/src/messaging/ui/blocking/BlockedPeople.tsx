/** "People you've blocked" on the account page (extension `account.sections`). */
import { SectionPanel } from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import type { Person } from '@rocketflare/shared/channels/index'
import { MESSAGING_GUARD } from '..'
import { avatarOf, personName } from '../channels/names'
import { PersonAvatar } from '../people/PersonAvatar'
import { useBlocks, useSetBlocked } from './useBlocks'

export function BlockedPeople() {
  const canAccess = useNavGuard()
  if (!canAccess(MESSAGING_GUARD)) return null
  return <List />
}

function List() {
  const people = useBlocks().data?.items
  if (!people) return null
  return (
    <SectionPanel title="People you've blocked" description="They aren't told.">
      {people.length ? (
        <ul className="divide-y divide-[color:var(--border-subtle)]">
          {people.map(person => (
            <Row key={person.id} person={person} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          You haven't blocked anyone. To block someone, open their profile.
        </p>
      )}
    </SectionPanel>
  )
}

function Row({ person }: { person: Person }) {
  const set = useSetBlocked()
  const name = personName(person)
  return (
    <li className="flex items-center gap-2 py-2">
      <PersonAvatar person={avatarOf(person)} size="sm" />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <button
        type="button"
        className="btn btn-outline btn-sm pointer-coarse:min-h-11"
        aria-label={`Unblock ${name}`}
        disabled={set.isPending}
        onClick={() => set.mutate({ person, on: false })}
      >
        Unblock
      </button>
    </li>
  )
}
