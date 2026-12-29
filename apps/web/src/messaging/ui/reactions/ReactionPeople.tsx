import { Modal, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { EmojiText } from '../custom-emoji/EmojiImage'
import { StandingBadge, standingOf } from '../guests/StandingBadge'
import { PersonAvatar } from '../people/PersonAvatar'
import { PERSON_NAME, PersonButton } from '../people/PersonButton'
import { useReactionPeople } from './useReactions'

/** Everyone who reacted to one message. */
export function ReactionPeople({
  channelId,
  messageId,
  place,
  onClose,
}: {
  channelId: string
  messageId: string
  place: Pick<Channel, 'guestIds' | 'teamIds'>
  onClose: () => void
}) {
  const reactions = useReactionPeople(channelId, messageId)
  return (
    <Modal open onClose={onClose} title="Who reacted" className="max-w-sm">
      {reactions.isPending ? (
        <SkeletonRows />
      ) : reactions.isError ? (
        <p role="alert" className="text-sm">
          {reactions.error.message}
        </p>
      ) : (
        <ul className="space-y-3">
          {reactions.data.items.map(({ emoji, people }) => (
            <li key={emoji}>
              <h3 className="text-lg">
                <EmojiText text={emoji} />
              </h3>
              <ul aria-label={`Reacted ${emoji}`}>
                {people.map(person => (
                  <li key={person.id} className="py-1 text-sm">
                    <PersonButton
                      userId={person.id}
                      onClick={onClose}
                      className="flex items-center gap-2 pointer-coarse:min-h-11"
                    >
                      <PersonAvatar
                        person={{ ...person, name: person.name ?? 'Unnamed' }}
                        size="sm"
                      />
                      <span className={PERSON_NAME}>{person.name ?? 'Unnamed'}</span>
                      <StandingBadge of={standingOf(place, person.id)} />
                    </PersonButton>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
