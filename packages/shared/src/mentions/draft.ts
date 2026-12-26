/**
 * A mention's name, and a draft as the phone app kept it before its box could format: `@Name` in the text, each
 * mention a span of it that knows whom it means. Pure.
 */
import { ECHO_MENTION } from '../at-echo/index'
import { CHANNEL_MENTION, personMention } from './index'

export interface Span {
  start: number
  end: number
  /** A person's id, or `channel`. */
  target: string
}

export interface Draft {
  text: string
  mentions: Span[]
}

export interface Named {
  id: string
  name: string | null
}

export const mentionLabel = (names: readonly Named[], userId: string) =>
  `@${names.find(one => one.id === userId)?.name?.trim() || 'someone'}`

/** What is sent: tokens in place of the names that are still whole words. */
export function toWire({ text, mentions }: Draft): string {
  let body = ''
  let from = 0
  for (const span of mentions) {
    // Letters added to the end of a name make it another word.
    if (/^[\p{L}\p{N}_]/u.test(text.slice(span.end))) continue
    body += text.slice(from, span.start)
    body +=
      span.target === 'channel'
        ? CHANNEL_MENTION
        : span.target === 'echo'
          ? ECHO_MENTION
          : personMention(span.target)
    from = span.end
  }
  return body + text.slice(from)
}
