/** The pile of pictures waiting to be added: why one cannot be, and how they are sent in batches. */
import {
  EMOJI_BATCH_CHARS,
  EMOJI_BATCH_MAX,
  type EmojiRefusal,
  emojiNameSchema,
  REFUSED,
} from '@rocketflare/shared/custom-emoji/index'
import type { Picture } from './pictures'

export interface Picked extends Picture {
  key: number
  file: string
  name: string
  /** What the server said of the last try. Cleared when the name is changed. */
  refused: EmojiRefusal | null
}

export interface Names {
  here: ReadonlyMap<string, unknown>
  standard: ReadonlyMap<string, unknown> | undefined
}

export function nameProblem(name: string, { here, standard }: Names) {
  if (!emojiNameSchema.safeParse(name).success) return REFUSED.bad_name
  if (standard?.has(name)) return REFUSED.standard_name
  if (here.has(name)) return REFUSED.name_taken
  return null
}

/** Why each cannot be added, by key. The first of two with one name can. */
export function problems(pile: readonly Picked[], names: Names) {
  const found = new Map<number, string>()
  const used = new Set<string>()
  for (const one of pile) {
    const why = one.problem
      ? REFUSED[one.problem]
      : (nameProblem(one.name, names) ??
        (used.has(one.name) ? 'Twice in this pile' : null) ??
        (one.refused && REFUSED[one.refused]))
    if (why) found.set(one.key, why)
    else used.add(one.name)
  }
  return found
}

/** By both of a request's limits: how many, and how much. */
export function batches<T>(all: readonly T[], chars: (one: T) => number = () => 0): T[][] {
  const out: T[][] = []
  let size = 0
  for (const one of all) {
    const last = out.at(-1)
    if (last && last.length < EMOJI_BATCH_MAX && size + chars(one) <= EMOJI_BATCH_CHARS) {
      last.push(one)
      size += chars(one)
    } else {
      out.push([one])
      size = chars(one)
    }
  }
  return out
}
