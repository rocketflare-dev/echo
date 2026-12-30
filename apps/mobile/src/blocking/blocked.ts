/** Whose messages are covered here, and which direct message is closed (`@rocketflare/shared/blocking`). Pure. */
import type { Channel, Person } from '@rocketflare/shared/channels/index'
import type { Message } from '@rocketflare/shared/messages/index'

export type Someone = NonNullable<Message['author']>

export const nameOf = ({ name, email }: { name: string | null; email?: string }) =>
  name?.trim() || email || 'Unnamed'

/** A deleted one has nothing left to cover. */
export const isFromBlocked = (
  { author, deletedAt }: Pick<Message, 'author' | 'deletedAt'>,
  ids: ReadonlySet<string>
) => author !== null && deletedAt === null && ids.has(author.id)

/** The other person in a direct message of two, when the reader has blocked them. */
export function blockedIn(
  { kind, withEcho, people }: Pick<Channel, 'kind' | 'withEcho' | 'people'>,
  ids: ReadonlySet<string>
): Person | undefined {
  const [one, ...more] = people
  return kind === 'dm' && !withEcho && one && more.length === 0 && ids.has(one.id) ? one : undefined
}

/** Who wrote it, for someone who may block them: not Echo, an app, oneself nor someone who left. */
export const authorToBlock = (
  { author, echo, app }: Pick<Message, 'author' | 'echo' | 'app'>,
  me: string
): Someone | null => (author?.id && !echo && !app && author.id !== me ? author : null)

export const withBlocked = (people: readonly Person[], { id, name, avatarUrl }: Someone) =>
  people.some(one => one.id === id) ? [...people] : [...people, { id, name, avatarUrl, email: '' }]
export const withoutBlocked = (people: readonly Person[], id: string) =>
  people.filter(one => one.id !== id)

export const BLOCK_WARNING =
  'You will not be able to write to each other directly. What they write elsewhere is covered until you show it, and does not notify you. They are not told.'
