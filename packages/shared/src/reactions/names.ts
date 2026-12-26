/** Every emoji by the short names people type, `:tada:`. A large list, so it is fetched the first time it is wanted. */

export interface NamedEmoji {
  emoji: string
  /** The first is the one shown. */
  names: string[]
  /** Its names and other words for it, to search by. */
  words: string
}

export interface EmojiList {
  all: readonly NamedEmoji[]
  byName: ReadonlyMap<string, string>
}

let list: Promise<EmojiList> | undefined

export function loadEmoji(): Promise<EmojiList> {
  list ??= import('gemoji').then(({ gemoji }) => ({
    all: gemoji.map(({ emoji, names, tags, description }) => ({
      emoji,
      names,
      words: [...names, ...tags, description].join(' ').replaceAll('_', ' ').toLowerCase(),
    })),
    byName: new Map(gemoji.flatMap(({ emoji, names }) => names.map(name => [name, emoji]))),
  }))
  // Not reached this time: the next use asks again.
  list.catch(() => {
    list = undefined
  })
  return list
}

/** Those whose name starts with `q`, then those with a word that does. */
export function findEmoji({ all }: EmojiList, q: string, most: number): NamedEmoji[] {
  const wanted = q.toLowerCase().replaceAll('_', ' ').trim()
  if (!wanted) return []
  const starts = all.filter(one =>
    one.names.some(name => name.replaceAll('_', ' ').startsWith(wanted))
  )
  const has = all.filter(one => ` ${one.words}`.includes(` ${wanted}`) && !starts.includes(one))
  // The shortest name first: `heart` before `heart_eyes`.
  starts.sort((a, b) => (a.names[0]?.length ?? 0) - (b.names[0]?.length ?? 0))
  return [...starts, ...has].slice(0, most)
}
