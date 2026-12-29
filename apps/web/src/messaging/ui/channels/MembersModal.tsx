import { ConfirmModal, Modal, SkeletonRows, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { ADD_MEMBERS_MAX, type Channel, type Person } from '@rocketflare/shared/channels/index'
import { useState } from 'react'
import { GuestActions } from '../community/GuestActions'
import { RemovedList } from '../community/RemovedList'
import { useAllowFiles, useCommunityPeople } from '../community/useCommunity'
import { GuestBadge } from '../guests/GuestBadge'
import { GuestInvites } from '../guests/GuestInvites'
import { useIsGuest } from '../guests/useIsGuest'
import { PersonAvatar } from '../people/PersonAvatar'
import { PERSON_NAME, PersonButton } from '../people/PersonButton'
import { PersonDot, StatusEmoji } from '../presence/Presence'
import { useAddMembers, useChannelMembers, useRemoveMember } from './hooks/useChannels'
import { avatarOf, personName } from './names'
import { PeoplePicker } from './PeoplePicker'

const TITLES = { members: 'Members', add: 'Add people', removed: 'Removed' }

/** Who is in a channel; adding people, and removing them where the server says the caller may. */
export function MembersModal({ channel, onClose }: { channel: Channel; onClose: () => void }) {
  const { user } = useAuth()
  const members = useChannelMembers(channel.id)
  const add = useAddMembers(channel.id)
  const remove = useRemoveMember(channel.id)
  const [chosen, setChosen] = useState<Person[]>([])
  const [view, setView] = useState<keyof typeof TITLES>('members')
  const [removing, setRemoving] = useState<Person>()
  const guest = useIsGuest()
  const canAdd = !guest && channel.isMember && channel.kind !== 'dm'
  const canInvite = canAdd && channel.kind === 'private'
  // A community channel's guests are anyone's to remove, and to let send files.
  const runsGuests = !guest && channel.community === true && channel.canRemoveGuests === true
  const community = useCommunityPeople(channel.id, runsGuests)
  const allow = useAllowFiles(channel.id)
  const items = members.data?.items ?? []
  const removed = community.data?.removed ?? []
  const mayUpload = new Set(community.data?.filesAllowed)

  return (
    <Modal open onClose={onClose} title={TITLES[view]}>
      {view === 'add' ? (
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
                  setView('members')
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
              onClick={() => setView('members')}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : view === 'removed' ? (
        <div className="space-y-3">
          <button
            type="button"
            className="btn btn-sm pointer-coarse:min-h-11"
            onClick={() => setView('members')}
          >
            Back to members
          </button>
          <RemovedList channelId={channel.id} removed={removed} />
        </div>
      ) : (
        <div className="space-y-3">
          {(canAdd || removed.length > 0) && (
            <div className="flex flex-wrap gap-2">
              {canAdd && (
                <button
                  type="button"
                  className="btn btn-sm pointer-coarse:min-h-11"
                  onClick={() => setView('add')}
                >
                  Add people
                </button>
              )}
              {removed.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost pointer-coarse:min-h-11"
                  onClick={() => setView('removed')}
                >
                  Removed ({removed.length})
                </button>
              )}
            </div>
          )}
          {community.isError && (
            <p role="alert" className="text-sm">
              Who may send files did not load.
            </p>
          )}
          {members.isPending ? (
            <SkeletonRows />
          ) : members.isError ? (
            <p role="alert">{members.error.message}</p>
          ) : (
            <ul aria-label="Members" className="divide-y divide-[color:var(--border-subtle)]">
              {items.map(person => {
                const outsider = channel.guestIds?.includes(person.id) === true
                const name = personName(person)
                return (
                  // Rows off screen are not laid out: a community channel holds 500.
                  <li
                    key={person.id}
                    // With actions beside them, a narrow row puts those below and keeps the name whole.
                    className={`flex items-center gap-2 py-2 [contain-intrinsic-size:auto_3rem] [content-visibility:auto] ${
                      outsider && runsGuests ? 'flex-wrap' : ''
                    }`}
                  >
                    <PersonButton
                      userId={person.id}
                      onClick={onClose}
                      className={`flex min-w-0 flex-1 items-center gap-2 pointer-coarse:min-h-11 ${
                        outsider && runsGuests ? 'basis-48' : ''
                      }`}
                    >
                      <PersonAvatar person={avatarOf(person)} size="sm" />
                      <span className="min-w-0 flex-1 text-left">
                        <span className={`block truncate ${PERSON_NAME}`}>
                          {name}
                          {person.id === user?.id && <span className="text-muted"> (you)</span>}
                        </span>
                        {mayUpload.has(person.id) && (
                          <span className="block text-muted text-xs">Can send files</span>
                        )}
                      </span>
                    </PersonButton>
                    <span className="ml-auto flex shrink-0 items-center gap-2">
                      <StatusEmoji userId={person.id} />
                      <PersonDot userId={person.id} activeOnly={guest && channel.community} />
                      {outsider && <GuestBadge />}
                      {outsider && runsGuests && person.id !== user?.id ? (
                        <GuestActions
                          name={name}
                          allowed={community.data && mayUpload.has(person.id)}
                          busy={allow.isPending}
                          onFiles={allowed => allow.mutate({ userId: person.id, allowed })}
                          onRemove={() => setRemoving(person)}
                        />
                      ) : (
                        !guest &&
                        channel.canRemoveMembers &&
                        person.id !== user?.id && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs pointer-coarse:min-h-11"
                            aria-label={`Remove ${name}`}
                            onClick={() => setRemoving(person)}
                          >
                            Remove
                          </button>
                        )
                      )}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
          {canInvite && <GuestInvites channelId={channel.id} />}
        </div>
      )}
      <ConfirmModal
        isOpen={removing !== undefined}
        title="Remove from this channel?"
        message={
          removing
            ? channel.community
              ? `${personName(removing)} will lose access at once, and cannot come back until someone here lets them in.`
              : `${personName(removing)} will lose access at once.`
            : ''
        }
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
