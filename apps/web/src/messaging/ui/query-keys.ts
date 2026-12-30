import { MESSAGING_APPS_ENTITY } from '@rocketflare/shared/apps/index'
import { MESSAGING_COMMUNITY_ENTITY } from '@rocketflare/shared/community/index'
import { CUSTOM_EMOJI_ENTITY } from '@rocketflare/shared/custom-emoji/index'
import { messagingDecisionsEntity } from '@rocketflare/shared/decisions/index'
import { MESSAGING_GUESTS_ENTITY } from '@rocketflare/shared/guests/index'
import { MESSAGING_HOME_ENTITY } from '@rocketflare/shared/home/index'
import { channelKeys } from '@rocketflare/shared/messaging/query-keys'
import { MESSAGING_CHAT_FACTS_ENTITY } from '@rocketflare/shared/pause-reading/index'
import { MESSAGING_REPORTS_ENTITY } from '@rocketflare/shared/reports/index'
import { MESSAGING_NOTICING_ENTITY } from '@rocketflare/shared/signals-reading/index'

export {
  blockKeys,
  channelKeys,
  echoStepKeys,
  mentionKeys,
  messageKeys,
  messagingQueryKeys,
  notificationKeys,
  presenceKeys,
  typingKeys,
} from '@rocketflare/shared/messaging/query-keys'

/** A channel's settings. Under the channels' root, so a nudge and a saved change read them again. */
export const channelSettingsKey = (id: string) => [...channelKeys.all, 'settings', id] as const

/** The tools Echo uses for the reader without asking. */
export const echoAlwaysKey = [...channelKeys.all, 'echo-always'] as const

/** What owners read of Ask Echo. Under the channels' root too, which a change of the setting nudges. */
export const oversightKeys = {
  setting: () => [...channelKeys.all, 'oversight'] as const,
  people: () => [...channelKeys.all, 'oversight-people'] as const,
  person: (userId: string) => [...channelKeys.all, 'oversight-people', userId] as const,
}

/** The root is the entity a change of the setting nudges. */
export const chatFactsKeys = {
  all: [MESSAGING_CHAT_FACTS_ENTITY] as const,
  setting: () => [MESSAGING_CHAT_FACTS_ENTITY, 'setting'] as const,
  source: (factId: string) => [MESSAGING_CHAT_FACTS_ENTITY, 'source', factId] as const,
}

/** The workspace's own emoji. The root is the entity nudged when one is added or removed. */
export const customEmojiKeys = {
  all: [CUSTOM_EMOJI_ENTITY] as const,
  list: () => [CUSTOM_EMOJI_ENTITY, 'list'] as const,
}

export const backgroundKeys = {
  all: ['messaging:background-work'] as const,
  list: (page: number) => ['messaging:background-work', page] as const,
  steps: (id: string) => ['messaging:background-work', 'steps', id] as const,
}

/** What deleting the reader's account would do. */
export const accountDeletionKey = ['messaging:account-deletion'] as const

/** The root is the entity a new or settled report nudges. */
export const reportKeys = {
  all: [MESSAGING_REPORTS_ENTITY] as const,
  list: (scope: string, status: string, page: number) =>
    [MESSAGING_REPORTS_ENTITY, scope, status, page] as const,
}

/** Invitations to people outside. The root is the entity a change to them nudges. */
export const guestKeys = {
  all: [MESSAGING_GUESTS_ENTITY] as const,
  waiting: (channelId: string) => [MESSAGING_GUESTS_ENTITY, channelId] as const,
}

/** A community channel's page and people. The root is the entity nudged when either changes. */
export const communityKeys = {
  all: [MESSAGING_COMMUNITY_ENTITY] as const,
  settings: (channelId: string) => [MESSAGING_COMMUNITY_ENTITY, 'settings', channelId] as const,
  people: (channelId: string) => [MESSAGING_COMMUNITY_ENTITY, 'people', channelId] as const,
}

/** The reader's Home. The root is the entity nudged when their page has changed. */
export const homeKeys = {
  all: [MESSAGING_HOME_ENTITY] as const,
}

/** What Echo notices, and the switches. The root is the entity a moved switch nudges. */
export const noticingKeys = {
  all: [MESSAGING_NOTICING_ENTITY] as const,
}

/** A channel's decisions. The root is the entity the server nudges for that channel. */
export const decisionKeys = {
  all: (channelId: string) => [messagingDecisionsEntity(channelId)] as const,
  list: (channelId: string, page: number, size: number, past: boolean) =>
    [messagingDecisionsEntity(channelId), past ? 'recorded' : 'holding', page, size] as const,
  suggested: (channelId: string) => [messagingDecisionsEntity(channelId), 'suggested'] as const,
  marks: (channelId: string) => [messagingDecisionsEntity(channelId), 'marks'] as const,
  one: (channelId: string, id: string) => [messagingDecisionsEntity(channelId), 'one', id] as const,
}

/** The apps that post in. The root is the entity nudged when one is added or changed. */
export const appKeys = {
  all: [MESSAGING_APPS_ENTITY] as const,
  list: () => [MESSAGING_APPS_ENTITY, 'list'] as const,
  channel: (channelId: string) => [MESSAGING_APPS_ENTITY, 'channel', channelId] as const,
}
