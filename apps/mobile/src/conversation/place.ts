/** Where the reader is in the list, from what the list measures. Pure. */
import type { Row } from './rows'

/** As far from the end as still counts as the bottom. */
const SLACK = 32
/** More is asked for when less than this many screens are left. */
const AHEAD = 1.5

export interface Measured {
  /** How far down the list is scrolled. */
  y: number
  /** The height of what is on screen, and of all of it. */
  viewport: number
  content: number
}

const below = ({ y, viewport, content }: Measured) => content - y - viewport

/**
 * Whether the reader is at the bottom, and so follows new messages. Only moving up takes them away from
 * it: a message that has just made the list longer does not.
 */
export function staysAtBottom(was: boolean, before: Measured, now: Measured): boolean {
  if (below(now) < SLACK) return true
  return was && now.y >= before.y - 1
}

/** Which end is close enough that its next page should be on its way. */
export function runningOut(now: Measured): { older: boolean; newer: boolean } {
  const ahead = now.viewport * AHEAD
  return { older: now.y < ahead, newer: below(now) < ahead }
}

/** The list now holds another part of the conversation, with nothing in common with the last. */
export function isReplaced(before: readonly Row[], now: readonly Row[]): boolean {
  const keys = new Set(before.flatMap(row => (row.kind === 'message' ? [row.key] : [])))
  // The first message of all takes the place of nothing.
  if (keys.size === 0 || now.length === 0) return false
  return !now.some(row => row.kind === 'message' && keys.has(row.key))
}

/**
 * What following a link does next. What is loaded for it may share messages with what was held, and the
 * list then stays where it is: so the message is gone to once it is there, and not only asked for.
 */
export function linkStep(
  target: number | undefined,
  held: boolean,
  asked: boolean
): 'go' | 'load' | 'wait' | 'none' {
  if (target === undefined) return 'none'
  if (held) return 'go'
  return asked ? 'wait' : 'load'
}

/**
 * Up to where opening a conversation reads it: all there was, however long the backlog, as on the web.
 * From a saved copy, only what the copy holds.
 */
export const openedTo = (lastSeq: number, saved: boolean, newestHeld: number) =>
  saved ? newestHeld : lastSeq
