/** What is said of a message where it is not drawn: to a screen reader, and in a line of a list. */
import { ABOUT_TEXT_MAX, type About } from '../ask-about/index'
import { ECHO_NAME, type Spent } from '../at-echo/index'
import { plainText } from './format'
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

export const ECHO_ASKS = `${ECHO_NAME} needs your approval`
export const ECHO_WORKING = `${ECHO_NAME} is looking for an answer…`

/** What a screen reader and a list say of one of Echo's messages. */
export function echoSays({ echo, body, mentions }: Pick<Message, 'echo' | 'body' | 'mentions'>) {
  if (echo?.state === 'thinking') return ECHO_WORKING
  if (echo?.state === 'asking') return `${ECHO_ASKS}: ${echo.ask?.question ?? ''}`
  return plainText(body, mentions)
}

/** "Used Google Calendar and Linear", or nothing. */
export function usedWords(services: readonly string[] = []): string {
  if (!services.length) return ''
  const last = services.at(-1)
  return `Used ${services.length > 1 ? `${services.slice(0, -1).join(', ')} and ${last}` : last}`
}

/** 950, 1.2k, 149k, 2.4M. */
function shortCount(count: number): string {
  const short = (n: number) => String(n < 10 ? Math.round(n * 10) / 10 : Math.round(n))
  if (count < 1000) return String(count)
  return count < 999_500 ? `${short(count / 1000)}k` : `${short(count / 1_000_000)}M`
}

/** "$0.0459 · 149k tokens", or nothing. `exact`: every digit of the tokens. */
export function spentWords(spent: Spent | null | undefined, exact = false): string {
  if (!spent) return ''
  const tokens = `${exact ? spent.tokens.toLocaleString('en') : shortCount(spent.tokens)} ${spent.tokens === 1 ? 'token' : 'tokens'}`
  if (spent.costMicrocents === null) return tokens
  return `$${(spent.costMicrocents / 100_000_000).toFixed(4)} · ${tokens}`
}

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

/** What the server will say of this message, for the box and a message on its way. */
export const aboutOf = (message: Message): About => ({
  id: message.id,
  rootId: message.rootId,
  seq: message.seq,
  author: authorName(message),
  authorId: message.author?.id ?? null,
  text: plainText(message.body, message.mentions).slice(0, ABOUT_TEXT_MAX),
  deleted: false,
})

export function aboutWords({ author, text, deleted }: About) {
  if (deleted) return 'Asking about a deleted message'
  return text ? `Asking about ${author}: ${text}` : `Asking about ${author}’s files`
}
