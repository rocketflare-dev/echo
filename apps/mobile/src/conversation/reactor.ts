/**
 * The reactions this person has just tapped, over what the server last said. What is held of a message is
 * only ever the server's, so an answer, a live change and a refusal can come in any order: whatever is
 * still wanted is drawn on top. One request at a time for each emoji on a message, and after it another
 * only if they have changed their mind since.
 */
import type { Message } from '@rocketflare/shared/messages/index'
import type { Reaction } from '@rocketflare/shared/reactions/index'
import { withReaction } from '@rocketflare/shared/reactions/show'

export interface Want {
  emoji: string
  on: boolean
}
type At = Pick<Message, 'id' | 'channelId'>

export interface ReactorOptions {
  put(message: At, want: Want): Promise<Message>
  /** Whether the server last said it is theirs. */
  isMine(message: At, emoji: string): boolean
  /** Holds the server's answer. Resolves once whoever shows the message has it. */
  saved(message: Message): Promise<unknown>
  /** `missed`: what was not done, unless they no longer want it. */
  refused(message: At, error: unknown, missed?: Want): void
}

export type Reactor = ReturnType<typeof createReactor>
const NONE: readonly Want[] = []

export function createReactor({ put, isMine, saved, refused }: ReactorOptions) {
  let wants: ReadonlyMap<string, readonly Want[]> = new Map()
  const listeners = new Set<() => void>()

  const wanted = (id: string, emoji: string) =>
    wants.get(id)?.find(want => want.emoji === emoji)?.on
  /** `undefined`: nothing more is wanted of it. */
  function want(id: string, emoji: string, on: boolean | undefined) {
    const held = wants.get(id) ?? NONE
    const others = held.filter(one => one.emoji !== emoji)
    // Its place is kept, so two new ones do not change places.
    const next =
      on === undefined
        ? others
        : others.length === held.length
          ? [...held, { emoji, on }]
          : held.map(one => (one.emoji === emoji ? { emoji, on } : one))
    const all = new Map(wants)
    if (next.length) all.set(id, next)
    else all.delete(id)
    wants = all
    for (const listener of listeners) listener()
  }

  async function run(message: At, emoji: string) {
    for (;;) {
      const on = wanted(message.id, emoji)
      if (on === undefined) return
      try {
        await saved(await put(message, { emoji, on }))
        if (wanted(message.id, emoji) !== on) continue
        want(message.id, emoji, undefined)
      } catch (error) {
        const missed = wanted(message.id, emoji) === on ? { emoji, on } : undefined
        want(message.id, emoji, undefined)
        refused(message, error, missed)
      }
      return
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** The same list until it changes. */
    wants: (id: string): readonly Want[] => wants.get(id) ?? NONE,
    /** On or off, by what is shown now and not by what was drawn when the finger came down. */
    toggle(message: At, emoji: string) {
      const before = wanted(message.id, emoji)
      want(message.id, emoji, !(before ?? isMine(message, emoji)))
      if (before === undefined) void run(message, emoji)
    },
    /** From the list of all emoji: one they have already is left as it is. */
    add(message: At, emoji: string) {
      const before = wanted(message.id, emoji)
      if (before ?? isMine(message, emoji)) return
      want(message.id, emoji, true)
      if (before === undefined) void run(message, emoji)
    },
  }
}

/** What to draw: the server's, with what they want over it. */
export const reactionsShown = (held: Reaction[], wants: readonly Want[], myName: string) =>
  wants.reduce((all, { emoji, on }) => withReaction(all, emoji, on, myName), held)
