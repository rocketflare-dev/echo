import { Modal, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import { PersonAvatar } from '../people/PersonAvatar'
import { useReactionPeople } from './useReactions'

/** Everyone who reacted to one message. */
export function ReactionPeople({
  channelId,
  messageId,
  onClose,
}: {
  channelId: string
  messageId: string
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
              <h3 className="text-lg">{emoji}</h3>
              <ul aria-label={`Reacted ${emoji}`}>
                {people.map(person => (
                  <li key={person.id} className="flex items-center gap-2 py-1 text-sm">
                    <PersonAvatar
                      person={{ ...person, name: person.name ?? 'Unnamed' }}
                      size="sm"
                    />
                    <span>{person.name ?? 'Unnamed'}</span>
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
