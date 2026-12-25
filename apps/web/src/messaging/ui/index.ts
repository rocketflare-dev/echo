import { HashtagIcon } from '@heroicons/react/24/outline'
import { defineDomainUi, type NavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import {
  MESSAGING_CHANNEL_SUBJECT,
  MESSAGING_ID,
  messagingShared,
} from '@rocketflare/shared/messaging/index'
import { messagingQueryKeys } from './query-keys'

export const MESSAGING_GUARD: NavGuard = { action: 'read', subject: MESSAGING_CHANNEL_SUBJECT }

const loadChannels = () => import('./channels/ChannelsPage')

export const messagingUi = defineDomainUi({
  id: MESSAGING_ID,
  shared: messagingShared,
  routes: [
    { path: '/channels', tier: 'workspace', load: loadChannels, guard: MESSAGING_GUARD },
    { path: '/channels/:channelId', tier: 'workspace', load: loadChannels, guard: MESSAGING_GUARD },
  ],
  nav: [
    {
      after: 'home',
      items: [
        {
          to: '/channels',
          label: 'Channels',
          icon: HashtagIcon,
          guard: MESSAGING_GUARD,
        },
      ],
    },
  ],
  queryKeys: messagingQueryKeys,
})
