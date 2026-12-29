import type { Channel } from '@rocketflare/shared/channels/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { GuestBadge } from './GuestBadge'

export type Standing = NonNullable<Message['authorIs']>
type Place = Pick<Channel, 'guestIds' | 'teamIds'>

/** What somebody in this channel is, where that is said: nothing for whoever the server names as neither. */
export function standingOf(
  place: Place | undefined,
  userId: string | null | undefined
): Standing | undefined {
  if (!userId) return undefined
  if (place?.guestIds?.includes(userId)) return 'guest'
  return place?.teamIds?.includes(userId) ? 'team' : undefined
}

/** "Team", beside one of the workspace's own people where outsiders are. Filled, where a guest's is an outline. */
export function TeamBadge() {
  return (
    <span className="shrink-0 rounded border border-primary bg-primary px-1 font-medium text-primary-content text-xs">
      Team
    </span>
  )
}

export function StandingBadge({ of }: { of: Standing | undefined }) {
  if (of === 'guest') return <GuestBadge />
  return of === 'team' ? <TeamBadge /> : null
}

/**
 * The same word in a conversation, under the author's picture and as quiet as the time: a box beside each name
 * crowds the text. Hung in the gutter the text leaves free, so it makes no row taller.
 */
export function StandingUnderPicture({ of }: { of: Standing | undefined }) {
  if (!of) return null
  return (
    <span className="absolute top-[2.625rem] left-0 flex w-7 justify-center text-xs leading-none">
      {of === 'guest' ? (
        <span className="text-muted">Guest</span>
      ) : (
        <span className="font-semibold text-primary">Team</span>
      )}
    </span>
  )
}
