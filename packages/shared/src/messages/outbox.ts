/** What was written and is not saved yet, on the web and on a phone: the steps it goes through. Pure. */
import type { MessageFile } from '../files/index'
import type { Named } from '../mentions/draft'

export interface Unsent {
  /** The same for every try, so the server saves the message once. */
  clientId: string
  /** As it is sent, mentions as tokens. */
  body: string
  /** The names to show them by meanwhile. */
  mentions: Named[]
  /** Already uploaded; a retry names the same ones. */
  files?: MessageFile[]
  createdAt: Date
  failed: boolean
  /** Why it was refused, when the server has something the sender can act on. */
  reason?: string
}

/** One of them is on its way (`failed: false`), or did not get there. */
export const marked = <T extends Pick<Unsent, 'clientId'>>(
  all: readonly T[],
  clientId: string,
  change: Partial<T>
): T[] => all.map(one => (one.clientId === clientId ? { ...one, ...change } : one))

/** Those that are not in `saved` (`savedClientIds`): a saved one can arrive before the answer does. */
export const stillUnsent = <T extends Pick<Unsent, 'clientId'>>(
  all: readonly T[],
  saved: ReadonlySet<string>
): T[] => all.filter(one => !saved.has(one.clientId))

/** Runs the work of each line one after another, so messages arrive in written order. */
export function createLines() {
  const lines = new Map<string, Promise<void>>()
  return (line: string, work: () => Promise<void>): Promise<void> => {
    const turn = (lines.get(line) ?? Promise.resolve()).then(work)
    lines.set(line, turn)
    return turn
  }
}
