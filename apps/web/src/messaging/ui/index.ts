import { AtSymbolIcon, ChatBubbleBottomCenterTextIcon } from '@heroicons/react/24/outline'
import { defineDomainUi, type NavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { mentionListResponseSchema } from '@rocketflare/shared/mentions/index'
import {
  MESSAGING_CHANNEL_SUBJECT,
  MESSAGING_ID,
  messagingShared,
} from '@rocketflare/shared/messaging/index'
import { messagingPanel } from './panel'
import { mentionKeys, messagingQueryKeys } from './query-keys'
import { messagingCommands } from './search/commands'

export const MESSAGING_GUARD: NavGuard = { action: 'read', subject: MESSAGING_CHANNEL_SUBJECT }

const loadChannels = () => import('./channels/ChannelsPage')

const MENTIONS_BADGE = 'messaging:mentions'

export const messagingUi = defineDomainUi({
  id: MESSAGING_ID,
  shared: messagingShared,
  routes: [
    // `/` sends a person on to their last conversation, or to the welcome page at `/home`.
    { path: '/', load: () => import('./home/Landing'), guard: MESSAGING_GUARD },
    { path: '/home', load: () => import('./home/WelcomePage'), guard: MESSAGING_GUARD },
    { path: '/channels', tier: 'workspace', load: loadChannels, guard: MESSAGING_GUARD },
    { path: '/channels/:channelId', tier: 'workspace', load: loadChannels, guard: MESSAGING_GUARD },
    {
      path: '/mentions',
      tier: 'workspace',
      load: () => import('./mentions/MentionsPage'),
      guard: MESSAGING_GUARD,
    },
    {
      path: '/threads',
      tier: 'workspace',
      load: () => import('./threads/ThreadsPage'),
      guard: MESSAGING_GUARD,
    },
  ],
  // Channels and direct messages are sections of the panel (`ui/shell/EchoPanel.tsx`), not items here.
  nav: [
    {
      after: 'home',
      items: [
        {
          to: '/mentions',
          label: 'Mentions',
          icon: AtSymbolIcon,
          guard: MESSAGING_GUARD,
          badgeKey: MENTIONS_BADGE,
          badgeTone: 'accent',
          badgeLabel: 'unread',
        },
        {
          to: '/threads',
          label: 'Threads',
          icon: ChatBubbleBottomCenterTextIcon,
          guard: MESSAGING_GUARD,
        },
      ],
    },
  ],
  navBadges: {
    [MENTIONS_BADGE]: {
      queryKey: mentionKeys.unreadCount(),
      path: '/api/messaging/mentions?pageSize=1',
      count: body => mentionListResponseSchema.parse(body).unreadCount,
      guard: MESSAGING_GUARD,
    },
  },
  queryKeys: messagingQueryKeys,
  extensions: {
    'global-search.commands': messagingCommands(MESSAGING_GUARD),
    'shell.panel': [{ ...messagingPanel, guard: MESSAGING_GUARD }],
  },
})
