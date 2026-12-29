import { ChatBubbleLeftIcon, HashtagIcon, LockClosedIcon } from '@heroicons/react/24/outline'
import type { ChannelKind } from '@rocketflare/shared/channels/index'
import { useState } from 'react'

const KINDS = {
  public: { Icon: HashtagIcon, label: 'Public channel' },
  private: { Icon: LockClosedIcon, label: 'Private channel' },
  dm: { Icon: ChatBubbleLeftIcon, label: 'Direct message' },
} as const

/**
 * A channel with a picture shows it where its `#` or lock was: in the same space in a list, and as tall as the
 * name and the line below it when `large`, at the head of its conversation.
 */
export function ChannelIcon({
  kind,
  pictureUrl,
  large = false,
  community = false,
}: {
  kind: ChannelKind
  pictureUrl?: string | null
  large?: boolean
  /** Outsiders join it (`@rocketflare/shared/community`): the same `#`, named for what it is. */
  community?: boolean
}) {
  const { Icon } = KINDS[kind]
  const label = community ? 'Community channel' : KINDS[kind].label
  // The address that did not load: another picture has another one, and is tried.
  const [broken, setBroken] = useState<string>()
  const picture = pictureUrl && pictureUrl !== broken ? pictureUrl : undefined
  return (
    <span role="img" aria-label={label} className="relative flex shrink-0">
      {picture ? (
        <>
          <img
            src={picture}
            alt=""
            width={large ? 36 : 16}
            height={large ? 36 : 16}
            className={`object-cover ${large ? 'h-9 w-9 rounded-md' : 'h-4 w-4 rounded-sm'}`}
            onError={() => setBroken(picture)}
          />
          {kind === 'private' && (
            <span className="absolute -right-1 -bottom-1 rounded-sm bg-neutral text-neutral-content">
              <LockClosedIcon
                aria-hidden="true"
                className={`block ${large ? 'h-3.5 w-3.5' : 'h-2.5 w-2.5'}`}
              />
            </span>
          )}
        </>
      ) : (
        <Icon aria-hidden="true" className="h-4 w-4 text-muted" />
      )}
    </span>
  )
}
