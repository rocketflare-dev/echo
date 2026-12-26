/** Who is shown as writing and for how long, and how seldom a writer says so. */
import { TYPING_AGAIN_MS, TYPING_SHOWN_MS } from './index'

export interface Typist {
  id: string
  name: string | null
  until: number
  /** Their message has just come: word of the typing before it may still be on its way. */
  sent?: boolean
}
export const NOBODY: Typist[] = []
const SENT_MS = 2000

/** Someone who writes a word and sends it is not announced. */
const FIRST_MS = 1000

export const stillTyping = (held: readonly Typist[] | undefined, now: number): Typist[] =>
  (held ?? NOBODY).filter(one => one.until > now)

/** Word that this person is writing. */
export function heardTyping(
  held: readonly Typist[] | undefined,
  person: { id: string; name: string | null },
  now: number
): Typist[] {
  const all = stillTyping(held, now)
  const known = all.find(one => one.id === person.id)
  if (known?.sent) return all
  const typist = { ...person, until: now + TYPING_SHOWN_MS }
  // In place, so the names do not change order as they type.
  return known ? all.map(one => (one === known ? typist : one)) : [...all, typist]
}

/** Who sent the messages after `before`. */
export const sendersSince = (
  messages: readonly { seq: number; author: { id: string } | null }[],
  before: number
) => new Set(messages.filter(m => m.seq > before).map(m => m.author?.id))

/** A message from someone ends their typing. */
export const endTyping = (
  held: readonly Typist[] | undefined,
  senders: ReadonlySet<string | undefined>,
  now: number
): Typist[] => [
  ...(held ?? NOBODY).filter(one => !senders.has(one.id)),
  ...[...senders].flatMap(id => (id ? [{ id, name: null, until: now + SENT_MS, sent: true }] : [])),
]

/** How long until the first of them is to be looked at again. */
export const nextTypingEnd = (held: readonly Typist[], now: number) =>
  Math.max(0, Math.min(...held.map(one => one.until)) - now) + 1

export function typingText(names: (string | null)[]): string {
  const [one, two, ...more] = names.map(name => name ?? 'Someone')
  if (!one) return ''
  if (!two) return `${one} is typing…`
  if (!more.length) return `${one} and ${two} are typing…`
  return `${one}, ${two} and ${more.length} ${more.length === 1 ? 'other' : 'others'} are typing…`
}

export type TypingTeller = ReturnType<typeof createTypingTeller>

/** `typed` on each change of the text, `stopped` once there is none or it is sent. */
export function createTypingTeller(tell: () => void) {
  let last = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => {
    clearTimeout(timer)
    timer = undefined
  }
  return {
    typed() {
      const since = Date.now() - last
      if (timer !== undefined || since < TYPING_AGAIN_MS) return
      timer = setTimeout(
        () => {
          timer = undefined
          last = Date.now()
          tell()
        },
        since < TYPING_SHOWN_MS ? 0 : FIRST_MS
      )
    },
    stopped() {
      cancel()
      last = 0
    },
    cancel,
  }
}
