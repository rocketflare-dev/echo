/**
 * The files in each message box. Kept apart from the boxes, so they outlast a move to another conversation; like the
 * web app's, they do not outlast the app. Pure.
 */
import { chooseFiles, nameOf } from '@rocketflare/shared/files/choose'
import { bytesOf, MOST_WAITING_BYTES, type SendingFile } from './sending'

/** What a picker of the phone's hands over. */
export interface Found {
  /** Where it is to be copied from. */
  uri: string
  name: string
  size: number
  contentType: string
}

export interface InBox {
  items: SendingFile[]
  /** Why the last files chosen were not all taken, a line each. */
  refused: string[]
  /** How many are being copied. */
  adding: number
}
export const NONE: InBox = { items: [], refused: [], adding: 0 }

export interface ChosenOptions {
  /** Copies it into the app's own storage. */
  keep(found: Found): Promise<SendingFile>
  drop(files: readonly SendingFile[]): void
  /** The bytes of what is in the outbox. */
  waiting(): number
}

export type Chosen = ReturnType<typeof createChosen>

export function createChosen({ keep, drop, waiting }: ChosenOptions) {
  const boxes = new Map<string, InBox>()
  const listeners = new Set<() => void>()
  const inBox = (box: string) => boxes.get(box) ?? NONE
  const change = (box: string, part: (now: InBox) => Partial<InBox>) => {
    boxes.set(box, { ...inBox(box), ...part(inBox(box)) })
    for (const listener of listeners) listener()
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    inBox,

    async add(box: string, found: readonly Found[]) {
      const { items, adding } = inBox(box)
      const { taken, refused } = chooseFiles(found, items.length + adding)
      let total = waiting() + bytesOf([...boxes.values()].flatMap(one => one.items))
      const fit = taken.filter(file => {
        total += file.size
        if (total <= MOST_WAITING_BYTES) return true
        total -= file.size
        refused.push(
          `${file.name} was not added. Too many files are waiting on this phone. Send or delete some of them first.`
        )
        return false
      })
      change(box, now => ({ refused, adding: now.adding + fit.length }))
      // One after another: together they would take the phone's memory.
      for (const file of fit) {
        const kept = await keep({ ...file, name: nameOf(file) }).catch(() => null)
        change(box, now => ({
          adding: now.adding - 1,
          ...(kept
            ? { items: [...now.items, kept] }
            : {
                refused: [
                  ...now.refused,
                  `${file.name} was not added. It could not be read, or the phone has no room for it.`,
                ],
              }),
        }))
      }
    },

    remove(box: string, key: string) {
      drop(inBox(box).items.filter(one => one.key === key))
      change(box, now => ({ items: now.items.filter(one => one.key !== key), refused: [] }))
    },

    /** They are in the outbox now. */
    sent: (box: string) => change(box, now => ({ items: [], refused: [], adding: now.adding })),

    say: (box: string, problem: string) => change(box, () => ({ refused: [problem] })),
  }
}
