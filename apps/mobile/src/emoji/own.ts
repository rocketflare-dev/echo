/** Finding the workspace's own emoji by name. Pure. */
import { nameInToken } from '@rocketflare/shared/custom-emoji/index'
import type { OwnEmoji } from '../server/read'

/** Drawn at once in the picker: a workspace may have thousands, and each is a picture to load. */
export const MOST_SHOWN = 60

export function finder(items: readonly OwnEmoji[]) {
  const byName = new Map(items.map(one => [one.name, one]))
  return (name: string) => byName.get(name)
}

/** Those whose name starts with `q`, then those that have it. */
export function ownNamed(items: readonly OwnEmoji[], q: string): OwnEmoji[] {
  const wanted = q.trim().toLowerCase().replace(/^:|:$/g, '').replace(/\s+/g, '-')
  if (!wanted) return [...items]
  const starts = items.filter(one => one.name.startsWith(wanted))
  return [...starts, ...items.filter(one => one.name.includes(wanted) && !starts.includes(one))]
}

/** The own emoji that `:name:` is, when the text is that alone. */
export function ownIn(text: string, find: (name: string) => OwnEmoji | undefined) {
  const name = nameInToken(text)
  return name ? find(name) : undefined
}
