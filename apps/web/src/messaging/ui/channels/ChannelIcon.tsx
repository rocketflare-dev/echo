import { ChatBubbleLeftIcon, HashtagIcon, LockClosedIcon } from '@heroicons/react/24/outline'
import type { ChannelKind } from '@rocketflare/shared/channels/index'

const KINDS = {
  public: { Icon: HashtagIcon, label: 'Public channel' },
  private: { Icon: LockClosedIcon, label: 'Private channel' },
  dm: { Icon: ChatBubbleLeftIcon, label: 'Direct message' },
} as const

export function ChannelIcon({ kind }: { kind: ChannelKind }) {
  const { Icon, label } = KINDS[kind]
  return (
    <span role="img" aria-label={label} className="shrink-0">
      <Icon aria-hidden="true" className="h-4 w-4 text-muted" />
    </span>
  )
}
