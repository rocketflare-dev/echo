/** `/channels` and `/channels/:channelId`: the list of channels beside the open conversation. */
import { ChatBubbleLeftRightIcon } from '@heroicons/react/24/outline'
import { EmptyState } from '@rocketflare/kit-sdk/ui-kit'
import { useParams, useSearchParams } from 'react-router'
import { DirectMessageWith } from '../search/DirectMessageWith'
import { BrowseChannels } from './BrowseChannels'
import { ChannelList } from './ChannelList'
import { ChannelView } from './ChannelView'
import { NewChannel } from './NewChannel'
import { NewDirectMessage } from './NewDirectMessage'

const VIEWS = { browse: BrowseChannels, new: NewChannel, dm: NewDirectMessage } as const

export default function ChannelsPage() {
  const { channelId } = useParams()
  const [params] = useSearchParams()
  const view = params.get('view')
  const View = view && Object.hasOwn(VIEWS, view) ? VIEWS[view as keyof typeof VIEWS] : null
  const withUser = params.get('with')
  const open = Boolean(channelId || View || withUser)

  return (
    <div className="flex h-full min-h-0">
      {/* On a phone, one column at a time. */}
      <div
        className={`channel-sidebar min-h-0 w-full flex-col md:flex md:w-64 md:shrink-0 ${
          open ? 'hidden' : 'flex'
        }`}
      >
        <ChannelList currentId={channelId} />
      </div>
      <div
        className={`min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--surface-panel)] md:flex ${open ? 'flex' : 'hidden'}`}
      >
        {channelId ? (
          <ChannelView channelId={channelId} />
        ) : View ? (
          <View />
        ) : withUser ? (
          <DirectMessageWith key={withUser} userId={withUser} />
        ) : (
          <EmptyState
            icon={ChatBubbleLeftRightIcon}
            message="Pick a conversation"
            description="Choose one from the list, browse public channels, or start a direct message."
            className="my-auto"
          />
        )}
      </div>
    </div>
  )
}
