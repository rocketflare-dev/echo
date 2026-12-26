/**
 * What the server's pictures and files are while the app runs: copies in the app's own cache folder, each asked for
 * with the session. Android's and React Native's picture loaders keep what they load on the disk whatever the server says
 * of it, and so are only ever given these. None is used by a later run of the app. Pure.
 */
export interface Copy {
  /** Where it is on the phone. */
  uri: string
  bytes: number
}

export interface HowCopied {
  /** What it is called on the phone: another app shows this. */
  name: string
  signal: AbortSignal
  onBytes(bytes: number): void
}

export interface ShownOptions {
  copy(path: string, how: HowCopied): Promise<Copy>
  remove(uri: string): void
  mostBytes: number
  /** More at once would hold up what is asked for besides. */
  atOnce: number
}

interface Coming {
  promise: Promise<string>
  start(): void
  /** Nobody waits for it any more. */
  drop(): void
  wanted: number
  watching: Set<(bytes: number) => void>
}

export interface Asked {
  uri: Promise<string>
  /** Not wanted any more by whoever asked. */
  leave(): void
}

export type Shown = ReturnType<typeof createShown>

export function createShown({ copy, remove, mostBytes, atOnce }: ShownOptions) {
  /** The one used longest ago first. */
  const held = new Map<string, Copy>()
  const coming = new Map<string, Coming>()
  /** The last asked for goes first: that is the one nearest the reader. */
  const waiting: Coming[] = []
  let running = 0

  function peek(path: string): string | undefined {
    const one = held.get(path)
    if (!one) return undefined
    held.delete(path)
    held.set(path, one)
    return one.uri
  }

  function makeRoom() {
    let total = [...held.values()].reduce((sum, one) => sum + one.bytes, 0)
    for (const [path, one] of held) {
      if (total <= mostBytes || held.size === 1) return
      held.delete(path)
      remove(one.uri)
      total -= one.bytes
    }
  }

  const next = () => {
    while (running < atOnce) {
      const one = waiting.pop()
      if (!one) return
      one.start()
    }
  }

  function begin(path: string, name: string): Coming {
    const stop = new AbortController()
    let resolve!: (uri: string) => void
    let reject!: (error: unknown) => void
    const promise = new Promise<string>((yes, no) => {
      resolve = yes
      reject = no
    })
    // Whoever asked has left, or hears of it by their own copy of the promise.
    promise.catch(() => {})
    const watching: Coming['watching'] = new Set()
    const here = () => coming.get(path) === one
    const one: Coming = {
      promise,
      wanted: 0,
      watching,
      async start() {
        running++
        try {
          const onBytes = (bytes: number) => {
            for (const tell of watching) tell(bytes)
          }
          const made = await copy(path, { name, signal: stop.signal, onBytes })
          if (here()) {
            held.set(path, made)
            makeRoom()
            resolve(made.uri)
          } else {
            remove(made.uri)
            reject(new Error('Not wanted any more'))
          }
        } catch (error) {
          reject(error)
        } finally {
          running--
          if (here()) coming.delete(path)
          next()
        }
      },
      drop() {
        coming.delete(path)
        const place = waiting.indexOf(one)
        if (place >= 0) waiting.splice(place, 1)
        stop.abort()
        reject(new Error('Not wanted any more'))
      },
    }
    coming.set(path, one)
    waiting.push(one)
    // All that is asked for in one go is in line before the first is chosen.
    queueMicrotask(next)
    return one
  }

  return {
    /** Where it is, when it is here already. */
    peek,

    ask(path: string, name: string, onBytes?: (bytes: number) => void): Asked {
      const uri = peek(path)
      if (uri) return { uri: Promise.resolve(uri), leave() {} }
      const one = coming.get(path) ?? begin(path, name)
      one.wanted++
      if (onBytes) one.watching.add(onBytes)
      let left = false
      return {
        uri: one.promise,
        leave() {
          if (left) return
          left = true
          if (onBytes) one.watching.delete(onBytes)
          one.wanted--
          if (one.wanted === 0 && coming.get(path) === one) one.drop()
        },
      }
    },

    /** It is no use as it is: the next to ask loads it again. */
    forget(path: string) {
      const one = held.get(path)
      held.delete(path)
      if (one) remove(one.uri)
    },

    /** Nothing stays: somebody left, or may not see something any more. */
    empty() {
      for (const one of [...coming.values()]) one.drop()
      for (const { uri } of held.values()) remove(uri)
      held.clear()
    },
  }
}

/** A name another app and the phone's own folders take, whatever its sender called it. */
export function safeName(name: string): string {
  const plain = name
    .replace(/[\p{Cc}\p{Cf}/\\:*?"<>|%#]/gu, '_')
    .replace(/^\.+/, '_')
    .trim()
  if (plain.length <= 100) return plain || 'file'
  const ending = /\.[A-Za-z0-9]{1,8}$/.exec(plain)?.[0] ?? ''
  return plain.slice(0, 100 - ending.length) + ending
}

/** `gone`: the server says it is not there for this person. `lost`: nothing answered, or it is unwell. */
export type Failure = 'gone' | 'lost'
export function failureOf(error: unknown): Failure {
  const { status = 0, unknownRoute } = (error ?? {}) as { status?: number; unknownRoute?: boolean }
  return !unknownRoute && [403, 404, 410].includes(status) ? 'gone' : 'lost'
}
