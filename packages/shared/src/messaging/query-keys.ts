/** Where the web app and the phone app each hold what they were sent, in their query caches. */
import { MESSAGING_BLOCKS_ENTITY } from '../blocking/index'
import { MESSAGING_PRESENCE_ENTITY } from '../presence/index'
import {
  MESSAGING_CHANNELS_ENTITY,
  MESSAGING_ECHO_STEPS_ENTITY,
  MESSAGING_MENTIONS_ENTITY,
  MESSAGING_MESSAGES_ENTITY,
  MESSAGING_TYPING_ENTITY,
  messagingChangesEntity,
} from './index'

export const channelKeys = {
  all: [MESSAGING_CHANNELS_ENTITY] as const,
  list: () => [MESSAGING_CHANNELS_ENTITY, 'list'] as const,
  /** Opening the caller's conversation with Echo. */
  echo: () => [MESSAGING_CHANNELS_ENTITY, 'echo'] as const,
  detail: (id: string) => [MESSAGING_CHANNELS_ENTITY, 'detail', id] as const,
  members: (id: string) => [MESSAGING_CHANNELS_ENTITY, 'members', id] as const,
  browse: (q: string, page: number) => [MESSAGING_CHANNELS_ENTITY, 'browse', q, page] as const,
  people: (q: string) => [MESSAGING_CHANNELS_ENTITY, 'people', q] as const,
  /** One person. Under the channels' root, so people coming and going refresh an open profile. */
  profile: (userId: string) => [MESSAGING_CHANNELS_ENTITY, 'profile', userId] as const,
}

export const messageKeys = {
  all: [MESSAGING_MESSAGES_ENTITY] as const,
  /** The channel's own pages. Its threads sit under it, so dropping it drops them too. */
  pages: (channelId: string) => [MESSAGING_MESSAGES_ENTITY, channelId] as const,
  threads: (channelId: string) => [MESSAGING_MESSAGES_ENTITY, channelId, 'thread'] as const,
  thread: (channelId: string, rootId: string) =>
    [MESSAGING_MESSAGES_ENTITY, channelId, 'thread', rootId] as const,
  /** Refetched by the nudge: asks for what changed and merges it into `pages`. */
  changes: (channelId: string) => [messagingChangesEntity(channelId)] as const,
}

export const mentionKeys = {
  all: [MESSAGING_MENTIONS_ENTITY] as const,
  list: (page: number) => [MESSAGING_MENTIONS_ENTITY, 'list', page] as const,
  unreadCount: () => [MESSAGING_MENTIONS_ENTITY, 'count'] as const,
}

export const typingKeys = {
  all: [MESSAGING_TYPING_ENTITY] as const,
  in: (channelId: string, rootId: string | null) =>
    [MESSAGING_TYPING_ENTITY, channelId, rootId ?? 'channel'] as const,
}

export const echoStepKeys = {
  all: [MESSAGING_ECHO_STEPS_ENTITY] as const,
  of: (messageId: string) => [MESSAGING_ECHO_STEPS_ENTITY, messageId] as const,
  spent: (messageId: string) => [MESSAGING_ECHO_STEPS_ENTITY, messageId, 'spent'] as const,
}

const NOTIFICATIONS = 'messaging:notifications'
export const notificationKeys = {
  all: [NOTIFICATIONS] as const,
  settings: () => [NOTIFICATIONS, 'settings'] as const,
  /** What this browser does, read from the browser itself. */
  device: () => [NOTIFICATIONS, 'device'] as const,
}

/** Whom the caller has blocked: the nudge of the same name reads it again. */
export const blockKeys = {
  all: [MESSAGING_BLOCKS_ENTITY] as const,
  list: () => [MESSAGING_BLOCKS_ENTITY, 'list'] as const,
}

/** Who is active, and their statuses. */
export const presenceKeys = {
  all: [MESSAGING_PRESENCE_ENTITY] as const,
  list: () => [MESSAGING_PRESENCE_ENTITY, 'list'] as const,
}

export const messagingQueryKeys = {
  [MESSAGING_PRESENCE_ENTITY]: presenceKeys,
  [MESSAGING_BLOCKS_ENTITY]: blockKeys,
  [NOTIFICATIONS]: notificationKeys,
  [MESSAGING_CHANNELS_ENTITY]: channelKeys,
  [MESSAGING_MESSAGES_ENTITY]: messageKeys,
  [MESSAGING_MENTIONS_ENTITY]: mentionKeys,
  [MESSAGING_TYPING_ENTITY]: typingKeys,
  [MESSAGING_ECHO_STEPS_ENTITY]: echoStepKeys,
} as const
