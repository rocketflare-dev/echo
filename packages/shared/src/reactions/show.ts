/** What a message's reactions look like, on the web and on a phone. Pure. */
import { REACTION_NAMES_MAX, type Reaction } from './index'

/** The reactions with the caller's `emoji` on or off. Already so: the same list. */
export function withReaction(
  reactions: Reaction[],
  emoji: string,
  on: boolean,
  myName: string
): Reaction[] {
  const held = reactions.find(one => one.emoji === emoji)
  if ((held?.mine ?? false) === on) return reactions
  if (!held) return [...reactions, { emoji, count: 1, mine: true, names: [myName] }]
  const count = held.count + (on ? 1 : -1)
  if (count <= 0) return reactions.filter(one => one !== held)
  const names = on
    ? [...held.names, myName].slice(0, REACTION_NAMES_MAX)
    : held.names.filter(name => name !== myName)
  return reactions.map(one => (one === held ? { emoji, count, mine: on, names } : one))
}

/** "Ann, Ben, and 2 others". Joined by hand: a phone's engine has no `Intl.ListFormat`. */
export function reactedBy({ count, names }: Pick<Reaction, 'count' | 'names'>): string {
  const rest = count - names.length
  const all = rest > 0 ? [...names, `${rest} ${rest === 1 ? 'other' : 'others'}`] : names
  if (all.length < 3) return all.join(' and ')
  return `${all.slice(0, -1).join(', ')}, and ${all.at(-1)}`
}
