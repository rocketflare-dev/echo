import {
  AtSymbolIcon,
  BellIcon,
  FaceSmileIcon,
  FlagIcon,
  PuzzlePieceIcon,
  ShieldCheckIcon,
  TrashIcon,
} from '@heroicons/react/24/outline'
import { defineDomainUi, type NavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { MESSAGING_APPS_ENTITY } from '@rocketflare/shared/apps/index'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'
import { MESSAGING_COMMUNITY_ENTITY } from '@rocketflare/shared/community/index'
import { CUSTOM_EMOJI_ENTITY } from '@rocketflare/shared/custom-emoji/index'
import { ECHO_OVERSIGHT_SUBJECT } from '@rocketflare/shared/echo-oversight/index'
import { MESSAGING_GUESTS_ENTITY } from '@rocketflare/shared/guests/index'
import { MESSAGING_HOME_ENTITY } from '@rocketflare/shared/home/index'
import { unreadMentionsResponseSchema } from '@rocketflare/shared/mentions/index'
import {
  MESSAGING_CHANNEL_SUBJECT,
  MESSAGING_ECHO_STEPS_ENTITY,
  MESSAGING_ID,
  MESSAGING_TYPING_ENTITY,
  messagingShared,
} from '@rocketflare/shared/messaging/index'
import {
  CHAT_FACTS_SUBJECT,
  MESSAGING_CHAT_FACTS_ENTITY,
} from '@rocketflare/shared/pause-reading/index'
import { MESSAGING_PRESENCE_ENTITY } from '@rocketflare/shared/presence/index'
import { MESSAGING_REPORTS_ENTITY } from '@rocketflare/shared/reports/index'
import {
  MESSAGING_NOTICING_ENTITY,
  NOTICING_SUBJECT,
} from '@rocketflare/shared/signals-reading/index'
import { createElement, lazy, Suspense } from 'react'
import { RobotOutlineIcon } from '@/ask-echo/ui/public'
import { DeleteAccountSection } from './account/DeleteAccountSection'
import { BlockedPeople } from './blocking/BlockedPeople'
import { takeChannelHint, takeRemoval } from './channels/live'
import { takeCommunity } from './community/live'
import { AlwaysAllowed } from './echo/AlwaysAllowed'
import type { EchoSettingsProps } from './echo/EchoSettings'
import { takeSteps } from './echo/steps'
import { noteForHome } from './home/live'
import { takeChanged, takeMessage } from './messages/live'
import { OwnNoticing } from './noticing/OwnNoticing'
import { DesktopBadge } from './notifications/DesktopBadge'
import { noteForDesktop } from './notifications/desktop'
import { NotificationsKeeper } from './notifications/NotificationsKeeper'
import { messagingPanel } from './panel'
import { AgreementGate } from './policies/AgreementGate'
import { AgreementSetting } from './policies/AgreementSetting'
import { PoliciesSection, SignInPolicyLinks } from './policies/PolicyLinks'
import { PresenceKeeper } from './presence/PresenceKeeper'
import { takePresence } from './presence/usePresence'
import {
  appKeys,
  chatFactsKeys,
  communityKeys,
  customEmojiKeys,
  guestKeys,
  homeKeys,
  mentionKeys,
  messagingQueryKeys,
  noticingKeys,
  reportKeys,
} from './query-keys'
import { AdminReportsSection } from './reports/AdminReports'
import { PasswordInstead } from './reviewer/PasswordInstead'
import { messagingCommands } from './search/commands'
import { takeTyping } from './typing/typing'

export const MESSAGING_GUARD: NavGuard = { action: 'read', subject: MESSAGING_CHANNEL_SUBJECT }

const loadChannels = () => import('./channels/ChannelsPage')
const loadApp = () => import('./apps/AppPage')

// A settings tab takes a node, not a `load`, so its chunk is lazy by hand.
const EchoSettings = lazy(() => import('./echo/EchoSettings'))

const EmojiSettings = lazy(() => import('./custom-emoji/EmojiSettings'))

const AppsSettings = lazy(() => import('./apps/AppsSettings'))

const BackgroundWork = lazy(() => import('./background/BackgroundWork'))

const NotificationSettings = lazy(() => import('./notifications/NotificationSettings'))

const ReportsSection = lazy(() => import('./reports/ReportsSection'))

const MENTIONS_BADGE = 'messaging:mentions'

/** One page for Echo, shown to whoever may change any part of it. */
const echoSettings = (may: EchoSettingsProps) =>
  may.facts || may.noticing || may.oversight
    ? [
        {
          id: 'ask-echo',
          label: 'Ask Echo',
          icon: createElement(RobotOutlineIcon, { className: 'w-4 h-4' }),
          group: 'AI',
          content: createElement(Suspense, { fallback: null }, createElement(EchoSettings, may)),
        },
      ]
    : []

export const messagingUi = defineDomainUi({
  id: MESSAGING_ID,
  shared: messagingShared,
  routes: [
    // Said after an account is deleted, to someone with no session.
    {
      path: '/account-deleted',
      tier: 'public',
      load: () => import('./account/AccountDeletedPage'),
    },
    // `/` sends a person on: to Home at `/home`, or to their last conversation.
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
    // One app that posts, from Settings and from a channel's settings. The server says who may change what.
    ...[
      { path: '/settings/apps', guard: { action: 'manage', subject: 'TenantMember' } as const },
      { path: '/channels/:channelId/apps', guard: MESSAGING_GUARD },
    ].flatMap(({ path, guard }) =>
      ['new', ':appId'].map(one => ({
        path: `${path}/${one}`,
        load: loadApp,
        guard,
      }))
    ),
    // From Settings, Ask Echo: one person's, as its owners may read it.
    {
      path: '/ask-echo/of/:userId',
      tier: 'workspace',
      load: () => import('./oversight/RecordPage'),
      guard: { action: 'manage', subject: ECHO_OVERSIGHT_SUBJECT },
    },
    // Where a fact kept from chat leads (kit-ui's `sourceFromFact`).
    {
      path: '/said/:factId',
      tier: 'workspace',
      load: () => import('./facts/SaidPage'),
      guard: MESSAGING_GUARD,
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
    // Outside the shell too: deleting the account needs no workspace. The phone app and the website link here.
    {
      path: '/delete-account',
      tier: 'noTenant',
      load: () => import('./account/DeleteAccountPage'),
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
  settingsTabs: ({ can }) => [
    // Every member's: the one section that opens Settings to them (`ui/pages/settings/tabs.ts`).
    {
      id: 'emoji',
      label: 'Emoji',
      icon: createElement(FaceSmileIcon, { className: 'w-4 h-4' }),
      group: 'Workspace',
      guard: MESSAGING_GUARD,
      content: createElement(Suspense, { fallback: null }, createElement(EmojiSettings)),
    },
    // Owners and admins: those who manage the workspace's people.
    ...(can('manage', 'TenantMember')
      ? [
          {
            id: 'apps',
            label: 'Apps',
            icon: createElement(PuzzlePieceIcon, { className: 'w-4 h-4' }),
            group: 'Integrations',
            content: createElement(Suspense, { fallback: null }, createElement(AppsSettings)),
          },
          {
            id: 'reports',
            label: 'Reports',
            icon: createElement(FlagIcon, { className: 'w-4 h-4' }),
            group: 'People and access',
            content: createElement(Suspense, { fallback: null }, createElement(ReportsSection)),
          },
        ]
      : []),
    ...echoSettings({
      facts: can('manage', CHAT_FACTS_SUBJECT),
      noticing: can('manage', NOTICING_SUBJECT),
      oversight: can('manage', ECHO_OVERSIGHT_SUBJECT),
    }),
  ],
  queryKeys: {
    ...messagingQueryKeys,
    [MESSAGING_REPORTS_ENTITY]: reportKeys,
    [MESSAGING_CHAT_FACTS_ENTITY]: chatFactsKeys,
    [MESSAGING_GUESTS_ENTITY]: guestKeys,
    [MESSAGING_COMMUNITY_ENTITY]: communityKeys,
    [MESSAGING_HOME_ENTITY]: homeKeys,
    [MESSAGING_NOTICING_ENTITY]: noticingKeys,
    [CUSTOM_EMOJI_ENTITY]: customEmojiKeys,
    [MESSAGING_APPS_ENTITY]: appKeys,
  },
  extensions: {
    // Mounted by `App.tsx` on every page, signed in or not.
    'app.root': [NotificationsKeeper, DesktopBadge, AgreementGate, PresenceKeeper],
    // Asked first about every live update (`WebSocketProvider`).
    'realtime.handlers': [
      noteForDesktop,
      noteForHome,
      takeRemoval,
      takeMessage,
      takeChanged,
      takeChannelHint,
      takeCommunity,
      takeTyping,
      takeSteps,
      takePresence,
    ],
    // Each changes its own query alone, so a page that missed one reads nothing else again. One's own presence
    // is told at every opening.
    'realtime.alone': [
      MESSAGING_PRESENCE_ENTITY,
      MESSAGING_TYPING_ENTITY,
      MESSAGING_ECHO_STEPS_ENTITY,
    ],
    // Under the sign-in options (`ui/pages/Login.tsx`).
    'login.footer': [SignInPolicyLinks],
    // In place of "Check your email", for a store's reviewer alone (the same page).
    'login.sent': [PasswordInstead],
    // Admin → Reports (`ui/pages/admin/Reports.tsx`).
    'admin.reports': [AdminReportsSection],
    // A tab beside the agents and their runs (`ui/pages/agents/AgentsPage.tsx`).
    'agents.sections': [
      {
        id: 'background',
        label: 'Background work',
        guard: { action: 'manage', subject: CHAT_FACTS_SUBJECT },
        panel: BackgroundWork,
      },
    ],
    // Under the workspace's preferences (`ui/pages/settings/General.tsx`).
    'settings.general': [AgreementSetting],
    // Sections of the account page (`ui/pages/Profile.tsx`).
    'account.sections': [
      {
        id: 'notifications',
        label: 'Notifications',
        icon: BellIcon,
        group: 'Account',
        guard: MESSAGING_GUARD,
        panels: [NotificationSettings],
      },
      {
        id: 'privacy',
        label: 'Privacy',
        icon: ShieldCheckIcon,
        group: 'Your data',
        panels: [OwnNoticing, BlockedPeople, AlwaysAllowed, PoliciesSection],
      },
      {
        id: 'delete',
        label: 'Delete account',
        icon: TrashIcon,
        group: 'Your data',
        panels: [DeleteAccountSection],
      },
    ],
    'search.commands': messagingCommands(MESSAGING_GUARD),
    'shell.panel': [{ ...messagingPanel, guard: MESSAGING_GUARD }],
  },
})
