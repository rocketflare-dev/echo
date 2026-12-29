/** What a notification says: who, where and the start of the text. */
import type { PushPayload } from '@rocketflare/shared/notifications/index'
import { openMessagePath } from '@rocketflare/shared/notifications/index'

const BODY_MAX = 140
const NAME_MAX = 80

/** One line of at most `max` characters, counted whole, so no surrogate pair is cut. */
export function clip(value: string, max: number): string {
  const line = value.replace(/\s+/g, ' ').trim()
  // A character is at most two code units, so the rest of a long text is never split apart.
  const characters = Array.from(line.slice(0, (max + 1) * 2))
  return characters.length > max ? `${characters.slice(0, max - 1).join('')}…` : line
}

export interface Said {
  tenantId: string
  channelId: string
  /** `null` for a direct message. */
  channelName: string | null
  messageId: string
  rootId: string | null
  seq: number
  authorName: string | null
  /** The body with its mentions already as names. */
  text: string
  fileNames: string[]
  createdAt: Date
}

export function pushPayload(said: Said): PushPayload {
  const { tenantId, channelId, channelName, rootId, seq, fileNames } = said
  const who = clip(said.authorName ?? '', NAME_MAX) || 'Someone'
  const thread = rootId ? `thread=${rootId}&` : ''
  const files =
    fileNames.length === 1
      ? `Sent a file: ${clip(fileNames[0] ?? '', NAME_MAX)}`
      : fileNames.length
        ? `Sent ${fileNames.length} files`
        : ''
  return {
    title: channelName ? `${who} in #${clip(channelName, NAME_MAX)}` : who,
    body: clip(said.text, BODY_MAX) || files || 'New message',
    tag: said.messageId,
    url: openMessagePath(tenantId, `/channels/${channelId}?${thread}message=${seq}`),
    at: said.createdAt.getTime(),
  }
}
