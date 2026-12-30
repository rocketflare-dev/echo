/** How messages in a row share a name and a day, on the web and on a phone. Pure. */
import type { Message } from './index'

/** One person's messages this close together share a name and time. */
export const GROUP_MS = 5 * 60 * 1000

export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()

/** One person's messages within five minutes share a name and time. */
export const follows = (
  previous: { authorId: string | undefined; at: Date } | undefined,
  authorId: string | undefined,
  at: Date
) =>
  authorId !== undefined &&
  previous?.authorId === authorId &&
  sameDay(previous.at, at) &&
  at.getTime() - previous.at.getTime() < GROUP_MS

/**
 * Whose run a message is in, for `follows`. One a person posted through another app (`via`) starts a run of its
 * own, so that the app is said.
 */
export const groupOf = ({ author, via }: Pick<Message, 'author' | 'via'>) =>
  author ? (via ? `${author.id} via ${via}` : author.id) : undefined
