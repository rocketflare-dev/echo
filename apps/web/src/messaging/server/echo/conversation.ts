/** A person's own conversation with Echo: a direct message whose `dm_key` no set of people can have. */
import type { MessagingChannelRow } from '../../db/schema'

const PREFIX = 'echo:'
export const echoDmKey = (userId: string) => `${PREFIX}${userId}`

export const isEchoConversation = (channel: Pick<MessagingChannelRow, 'dmKey'>) =>
  channel.dmKey?.startsWith(PREFIX) ?? false
