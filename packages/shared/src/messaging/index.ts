/**
 * The `messaging` domain, shared half (docs/design/boundaries.md). Its contracts are in
 * `../channels` and `../messages`.
 */
import type { SharedDomain } from '@rocketflare/kit-contracts/plugins/types'

export const MESSAGING_ID = 'messaging'

/** The CASL subject: `read` and `create`. Which channel a person may open is decided per channel. */
export const MESSAGING_CHANNEL_SUBJECT = 'MessagingChannel'

/**
 * Query-key roots, and the `entity` of the nudges that refresh them. A nudge about a private channel
 * or a direct message goes only to the people in it, never to the whole workspace.
 */
export const MESSAGING_CHANNELS_ENTITY = 'messaging:channels'
/** The loaded pages of messages. Never nudged: a nudge would read every loaded page again. */
export const MESSAGING_MESSAGES_ENTITY = 'messaging:messages'
/** One root per channel, so a message moves only the tabs that have its channel open. */
export const messagingChangesEntity = (channelId: string) => `messaging:changes.${channelId}`

export const messagingShared = {
  id: MESSAGING_ID,
  label: 'Messaging',
  subjects: [MESSAGING_CHANNEL_SUBJECT],
} as const satisfies SharedDomain
