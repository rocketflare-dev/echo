import { AtSymbolIcon } from '@heroicons/react/24/outline'
import { defineDomainUi, type NavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'
import { ECHO_OVERSIGHT_SUBJECT } from '@rocketflare/shared/echo-oversight/index'
import { unreadMentionsResponseSchema } from '@rocketflare/shared/mentions/index'
import {
  MESSAGING_CHANNEL_SUBJECT,
  MESSAGING_ID,
  messagingShared,
} from '@rocketflare/shared/messaging/index'
import { createElement, lazy, Suspense } from 'react'
import { RobotOutlineIcon } from '@/ask-echo/ui/public'
import { takeChannelHint } from './channels/live'
import { AlwaysAllowed } from './echo/AlwaysAllowed'
import { takeSteps } from './echo/steps'
import { takeMessage } from './messages/live'
import { DesktopBadge } from './notifications/DesktopBadge'
import { noteForDesktop } from './notifications/desktop'
import { NotificationsKeeper } from './notifications/NotificationsKeeper'
import { NotificationsLink } from './notifications/NotificationsLink'
import { messagingPanel } from './panel'
import { mentionKeys, messagingQueryKeys } from './query-keys'
import { messagingCommands } from './search/commands'
import { takeTyping } from './typing/typing'

export const MESSAGING_GUARD: NavGuard = { action: 'read', subject: MESSAGING_CHANNEL_SUBJECT }

const loadChannels = () => import('./channels/ChannelsPage')

// A settings tab takes a node, not a `load`, so its chunk is lazy by hand.
const OversightSection = lazy(() => import('./oversight/OversightSection'))

const MENTIONS_BADGE = 'messaging:mentions'

export const messagingUi = defineDomainUi({
  id: MESSAGING_ID,
  shared: messagingShared,
  routes: [
    // `/` sends a person on to their last conversation, or to the welcome page at `/home`.
    { path: '/', load: () => import('./home/Landing'), guard: MESSAGING_GUARD },
    { path: '/home', load: () => import('./home/WelcomePage'), guard: MESSAGING_GUARD },
    // The panel's "Ask Echo" (`ask-echo/ui`): the caller's own conversation with it.
    {
      path: '/ask-echo',
      tier: 'workspace',
      load: () => import('./echo/OpenEcho'),
      guard: [{ domain: ASK_ECHO_ID }, MESSAGING_GUARD],
    },
    { path: '/channels', tier: 'workspace', load: loadChannels, guard: MESSAGING_GUARD },
    { path: '/channels/:channelId', tier: 'workspace', load: loadChannels, guard: MESSAGING_GUARD },
    {
      path: '/channels/:channelId/settings',
      tier: 'workspace',
      load: loadChannels,
      guard: MESSAGING_GUARD,
    },
    // From Settings, Ask Echo: one person's, as its owners may read it.
    {
      path: '/ask-echo/of/:userId',
      tier: 'workspace',
      load: () => import('./oversight/RecordPage'),
      guard: { action: 'manage', subject: ECHO_OVERSIGHT_SUBJECT },
    },
    {
      path: '/mentions',
      tier: 'workspace',
      load: () => import('./mentions/MentionsPage'),
      guard: MESSAGING_GUARD,
    },
    {
      path: '/notification-settings',
      load: () => import('./notifications/NotificationSettingsPage'),
      guard: MESSAGING_GUARD,
    },
    // Where a notification leads. Outside the shell, so it also works with no workspace selected.
    {
      path: '/open/:tenantId',
      tier: 'noTenant',
      load: () => import('./notifications/OpenPage'),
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
      ],
    },
  ],
  navBadges: {
    [MENTIONS_BADGE]: {
      queryKey: mentionKeys.unreadCount(),
      path: '/api/messaging/mentions/unread',
      count: body => unreadMentionsResponseSchema.parse(body).unreadCount,
      guard: MESSAGING_GUARD,
    },
  },
  settingsTabs: ({ can }) =>
    can('manage', ECHO_OVERSIGHT_SUBJECT)
      ? [
          {
            id: 'ask-echo',
            label: 'Ask Echo',
            icon: createElement(RobotOutlineIcon, { className: 'w-4 h-4' }),
            group: 'AI',
            content: createElement(Suspense, { fallback: null }, createElement(OversightSection)),
          },
        ]
      : [],
  queryKeys: messagingQueryKeys,
  extensions: {
    // Mounted by `App.tsx` on every page, signed in or not.
    'app.root': [NotificationsKeeper, DesktopBadge],
    // Asked first about every live update (`WebSocketProvider`).
    'realtime.handlers': [noteForDesktop, takeMessage, takeChannelHint, takeTyping, takeSteps],
    // Sections of the account page (`ui/pages/Profile.tsx`).
    'account.sections': [NotificationsLink, AlwaysAllowed],
    'global-search.commands': messagingCommands(MESSAGING_GUARD),
    'shell.panel': [{ ...messagingPanel, guard: MESSAGING_GUARD }],
  },
})
