import { channelKeys } from '@rocketflare/shared/messaging/query-keys'

export {
  channelKeys,
  echoStepKeys,
  mentionKeys,
  messageKeys,
  messagingQueryKeys,
  notificationKeys,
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
