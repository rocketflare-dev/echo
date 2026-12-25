import {
  MESSAGING_CHANNELS_ENTITY,
  MESSAGING_MESSAGES_ENTITY,
  messagingChangesEntity,
} from '@rocketflare/shared/messaging/index'

export const channelKeys = {
  all: [MESSAGING_CHANNELS_ENTITY] as const,
  list: () => [MESSAGING_CHANNELS_ENTITY, 'list'] as const,
  detail: (id: string) => [MESSAGING_CHANNELS_ENTITY, 'detail', id] as const,
  members: (id: string) => [MESSAGING_CHANNELS_ENTITY, 'members', id] as const,
  browse: (q: string, page: number) => [MESSAGING_CHANNELS_ENTITY, 'browse', q, page] as const,
  people: (q: string) => [MESSAGING_CHANNELS_ENTITY, 'people', q] as const,
}

export const messageKeys = {
  all: [MESSAGING_MESSAGES_ENTITY] as const,
  pages: (channelId: string) => [MESSAGING_MESSAGES_ENTITY, channelId] as const,
  /** Refetched by the nudge: asks for what changed and merges it into `pages`. */
  changes: (channelId: string) => [messagingChangesEntity(channelId)] as const,
}

export const messagingQueryKeys = {
  [MESSAGING_CHANNELS_ENTITY]: channelKeys,
  [MESSAGING_MESSAGES_ENTITY]: messageKeys,
} as const
