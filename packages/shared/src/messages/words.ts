/** What is said of a message where it is not drawn: to a screen reader, and in a line of a list. */
import { ECHO_NAME } from '../at-echo/index'
import { plainText } from '../mentions/draft'
import type { Message } from './index'

/** Echo's messages have no author and say so with `echo`: it has not left. */
export const authorName = ({
  author,
  echo,
}: {
  author: { name: string | null } | null
  echo?: object | null
}) => {
  if (echo) return ECHO_NAME
  return author ? (author.name ?? 'Unnamed') : 'Someone who left'
}

export const ECHO_WORKING = `${ECHO_NAME} is looking for an answer…`

/** What a screen reader and a list say of one of Echo's messages. */
export const echoSays = (message: Pick<Message, 'echo' | 'body' | 'mentions'>) =>
  message.echo?.state === 'thinking' ? ECHO_WORKING : plainText(message.body, message.mentions)

/** Its text, or the names of its files when it has none. */
export const saidIn = (message: Pick<Message, 'body' | 'mentions' | 'files'>) =>
  plainText(message.body, message.mentions).slice(0, 200) ||
  message.files.map(file => file.name).join(', ')

/** Messages from others that have just arrived: the one, or how many. */
export function saysArrived(others: readonly Message[]): string {
  const [one] = others
  if (!one) return ''
  if (others.length > 1) return `${others.length} new messages`
  // At work, its line already starts with its name.
  if (one.echo?.state === 'thinking') return echoSays(one)
  if (one.echo) return `${authorName(one)}: ${echoSays(one).slice(0, 200)}`
  return `${authorName(one)}: ${
    plainText(one.body, one.mentions).slice(0, 200) ||
    `shared ${one.files.map(file => file.name).join(', ')}`
  }`
}

/** Of the message a link points at. */
export const saysLinked = (message: Message) =>
  message.deletedAt
    ? 'Linked message: deleted'
    : `Linked message from ${authorName(message)}: ${saidIn(message)}`
