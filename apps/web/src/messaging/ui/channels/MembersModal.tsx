import { ConfirmModal, Modal, SkeletonRows, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { ADD_MEMBERS_MAX, type Channel, type Person } from '@rocketflare/shared/channels/index'
import { useState } from 'react'
import { GuestBadge } from '../guests/GuestBadge'
import { GuestInvites } from '../guests/GuestInvites'
import { useIsGuest } from '../guests/useIsGuest'
import { PersonAvatar } from '../people/PersonAvatar'
import { PERSON_NAME, PersonButton } from '../people/PersonButton'
import { PersonDot, StatusEmoji } from '../presence/Presence'
import { useAddMembers, useChannelMembers, useRemoveMember } from './hooks/useChannels'
import { avatarOf, personName } from './names'
import { PeoplePicker } from './PeoplePicker'

/** Who is in a channel; adding people, and removing them where the server says the caller may. */
export function MembersModal({ channel, onClose }: { channel: Channel; onClose: () => void }) {
  const { user } = useAuth()
  const members = useChannelMembers(channel.id)
  const add = useAddMembers(channel.id)
  const remove = useRemoveMember(channel.id)
  const [chosen, setChosen] = useState<Person[]>([])
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Person>()
  const guest = useIsGuest()
  const canAdd = !guest && channel.isMember && channel.kind !== 'dm'
  const canInvite = canAdd && channel.kind === 'private'
  const items = members.data?.items ?? []

  return (
    <Modal open onClose={onClose} title={adding ? 'Add people' : 'Members'}>
      {adding ? (
        <form
          className="space-y-3"
          onSubmit={e => {
            e.preventDefault()
            if (chosen.length === 0) return
            add.mutate(
              chosen.map(p => p.id),
              {
                onSuccess: () => {
                  setChosen([])
                  setAdding(false)
                },
              }
            )
          }}
        >
          <PeoplePicker
            label="Who to add"
            chosen={chosen}
            onChange={setChosen}
            max={ADD_MEMBERS_MAX}
            exclude={new Set(items.map(p => p.id))}
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="btn btn-primary btn-sm pointer-coarse:min-h-11"
              disabled={chosen.length === 0 || add.isPending}
            >
              Add
            </button>
            <button
              type="button"
              className="btn btn-sm pointer-coarse:min-h-11"
              onClick={() => setAdding(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          {canAdd && (
            <button
              type="button"
              className="btn btn-sm pointer-coarse:min-h-11"
              onClick={() => setAdding(true)}
            >
              Add people
            </button>
          )}
          {members.isPending ? (
            <SkeletonRows />
          ) : members.isError ? (
            <p role="alert">{members.error.message}</p>
          ) : (
            <ul aria-label="Members" className="divide-y divide-[color:var(--border-subtle)]">
              {items.map(person => (
                <li key={person.id} className="flex items-center gap-2 py-2">
                  <PersonButton
                    userId={person.id}
                    onClick={onClose}
                    className="flex min-w-0 flex-1 items-center gap-2 pointer-coarse:min-h-11"
                  >
                    <PersonAvatar person={avatarOf(person)} size="sm" />
                    <span className={`min-w-0 flex-1 truncate ${PERSON_NAME}`}>
                      {personName(person)}
                      {person.id === user?.id && <span className="text-muted"> (you)</span>}
                    </span>
                  </PersonButton>
                  <StatusEmoji userId={person.id} />
                  <PersonDot userId={person.id} />
                  {channel.guestIds?.includes(person.id) && <GuestBadge />}
                  {!guest && channel.canRemoveMembers && person.id !== user?.id && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs pointer-coarse:min-h-11"
                      aria-label={`Remove ${personName(person)}`}
                      onClick={() => setRemoving(person)}
                    >
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canInvite && <GuestInvites channelId={channel.id} />}
        </div>
      )}
      <ConfirmModal
        isOpen={removing !== undefined}
        title="Remove from this channel?"
        message={removing ? `${personName(removing)} will lose access at once.` : ''}
        confirmText="Remove"
        confirmButtonClass="btn-error"
        isLoading={remove.isPending}
        onCancel={() => setRemoving(undefined)}
        onConfirm={() => {
          if (removing) remove.mutate(removing.id, { onSettled: () => setRemoving(undefined) })
        }}
      />
    </Modal>
  )
}
