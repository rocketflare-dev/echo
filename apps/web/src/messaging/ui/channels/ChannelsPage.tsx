/**
 * `/channels` and `/channels/:channelId`: the open conversation, or its settings. The list is in the
 * navigation panel.
 */
import { ChatBubbleLeftRightIcon } from '@heroicons/react/24/outline'
import { EmptyState } from '@rocketflare/kit-sdk/ui-kit'
import { Navigate, useMatch, useParams, useSearchParams } from 'react-router'
import { useIsGuest } from '../guests/useIsGuest'
import { DirectMessageWith } from '../search/DirectMessageWith'
import { BrowseChannels } from './BrowseChannels'
import { ChannelSettingsView } from './ChannelSettingsView'
import { ChannelView } from './ChannelView'
import { NewChannel } from './NewChannel'
import { NewDirectMessage } from './NewDirectMessage'

const VIEWS = { browse: BrowseChannels, new: NewChannel, dm: NewDirectMessage } as const

export default function ChannelsPage() {
  const { channelId } = useParams()
  const [params] = useSearchParams()
  const settings = useMatch('/channels/:channelId/settings')
  const view = params.get('view')
  const View = view && Object.hasOwn(VIEWS, view) ? VIEWS[view as keyof typeof VIEWS] : null
  const withUser = params.get('with')
  const guest = useIsGuest()

  // Typed by hand: a guest has no settings, browsing or creating.
  if (guest && channelId && settings) return <Navigate to={`/channels/${channelId}`} replace />
  if (guest && !channelId && (view === 'browse' || view === 'new'))
    return <Navigate to="/" replace />

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-[color:var(--surface-panel)]">
      {channelId && settings ? (
        <ChannelSettingsView key={channelId} channelId={channelId} />
      ) : channelId ? (
        <ChannelView key={channelId} channelId={channelId} />
      ) : View ? (
        <View />
      ) : withUser ? (
        <DirectMessageWith key={withUser} userId={withUser} />
      ) : (
        <EmptyState
          icon={ChatBubbleLeftRightIcon}
          message="Pick a conversation"
          description={
            guest
              ? 'Choose one from the list, or start a direct message.'
              : 'Choose one from the list, browse public channels, or start a direct message.'
          }
          className="my-auto"
          action={
            // Where the panel is a drawer. A click on the shell's checkbox fires its `change`.
            <button
              type="button"
              className="btn btn-primary btn-sm lg:hidden pointer-coarse:min-h-11"
              aria-controls="app-drawer-side"
              onClick={() => document.getElementById('drawer-toggle')?.click()}
            >
              Show conversations
            </button>
          }
        />
      )}
    </div>
  )
}
