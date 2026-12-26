import { channelKeys } from '@rocketflare/shared/messaging/query-keys'

export {
  channelKeys,
  mentionKeys,
  messageKeys,
  messagingQueryKeys,
  notificationKeys,
  typingKeys,
} from '@rocketflare/shared/messaging/query-keys'

/** A channel's settings. Under the channels' root, so a nudge and a saved change read them again. */
export const channelSettingsKey = (id: string) => [...channelKeys.all, 'settings', id] as const
