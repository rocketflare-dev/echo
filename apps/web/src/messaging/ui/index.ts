import {
  AtSymbolIcon,
  ChatBubbleBottomCenterTextIcon,
  HashtagIcon,
} from '@heroicons/react/24/outline'
import { defineDomainUi, type NavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { mentionListResponseSchema } from '@rocketflare/shared/mentions/index'
import {
  MESSAGING_CHANNEL_SUBJECT,
  MESSAGING_ID,
  messagingShared,
} from '@rocketflare/shared/messaging/index'
import { mentionKeys, messagingQueryKeys } from './query-keys'
import { messagingCommands } from './search/commands'

export const MESSAGING_GUARD: NavGuard = { action: 'read', subject: MESSAGING_CHANNEL_SUBJECT }

const loadChannels = () => import('./channels/ChannelsPage')

const MENTIONS_BADGE = 'messaging:mentions'

export const messagingUi = defineDomainUi({
  id: MESSAGING_ID,
  shared: messagingShared,
  routes: [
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
        {
          to: '/channels',
          label: 'Channels',
          icon: HashtagIcon,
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
  extensions: { 'global-search.commands': messagingCommands(MESSAGING_GUARD) },
})
