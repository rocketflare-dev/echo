/**
 * What the app remembers for when there is no connection: encrypted files, one folder for each
 * server, person and organisation together.
 *
 * Everything runs in one line, in the order it was asked for, so nothing written before a wipe can
 * land after it. A `Saved` is the only way in, and is worthless once closed: whoever holds the one
 * of the last person or organisation can neither read nor write with it.
 */
import type { z } from 'zod'

export interface Scope {
  origin: string
  userId: string
  tenantId: string
}

export interface SavedFile {
  /** `folder/name`. */
  path: string
  size: number
  changedAt: number
}

/** `cache`: the phone may empty it when it is short of room. */
export type FolderKind = 'files' | 'cache'

/** The device's files. */
export interface SavedFiles {
  /** The records alone. */
  all(): Promise<SavedFile[]>
  /** Each folder there is, one for a scope, whether it holds records or the app's own files. */
  folders(): Promise<string[]>
  /** Where a scope's folder has files of the app's own. */
  address(folder: string, kind: FolderKind): string
  /** Null when there is none. */
  read(path: string): Promise<Uint8Array | null>
  write(path: string, bytes: Uint8Array): Promise<void>
  /** A record, or a folder with all in it, the app's own files too. No error when it is not there. */
  remove(path: string): Promise<void>
}

export interface SavedCipher {
  /** `label` is bound to the text: `open` with another one gives null. */
  seal(text: string, label: string): Promise<Uint8Array>
  open(bytes: Uint8Array, label: string): Promise<string | null>
  /** Without the key, whatever is left on the disk is noise. */
  dropKey(): Promise<void>
  hash(text: string): Promise<string>
}

export interface SavedOptions {
  files: SavedFiles
  cipher: SavedCipher
  maxAgeMs: number
  maxBytes: number
  now?(): number
}

export interface Saved {
  read<T>(name: string, schema: z.ZodType<T>): Promise<{ value: T; at: Date } | null>
  /**
   * `most`: how many records of this kind to keep, the oldest out first. A kind is the name up to its
   * dash: `chat-7` is a `chat`.
   */
  write(name: string, value: unknown, options?: { most?: number }): Promise<void>
  remove(name: string): Promise<void>
  /**
   * The address of a folder for files of the app's own, such as pictures. It goes when the records do.
   * Nothing encrypts, counts or tidies what is in it, and it may not exist yet. Null once closed.
   */
  folder(kind: FolderKind): Promise<string | null>
  close(): void
}

/** One screen's worth. Anything bigger is not kept, rather than pushing everything else out. */
const MAX_RECORD_CHARS = 1_000_000
/** Names reach here from links, so nothing but a plain file name is taken. */
const NAME = /^[a-z]+(-[A-Za-z0-9-]{1,64})?$/
/** Written by the person and nowhere else, so the last to go when room runs out. */
export const DRAFT = 'draft'

/** The folder of who was signed in last, which belongs to no organisation. */
const personScope = (origin: string): Scope => ({ origin, userId: '', tenantId: '' })
const labelOf = ({ origin, userId, tenantId }: Scope) =>
  JSON.stringify([new URL(origin).origin, userId, tenantId])

export type SavedStore = ReturnType<typeof createSavedStore>

export function createSavedStore(options: SavedOptions) {
  const { files, cipher, maxAgeMs, maxBytes, now = Date.now } = options
  let line: Promise<unknown> = Promise.resolve()

  /** Storage is a convenience: when it fails, there is nothing saved, and the app goes on. */
  function queue<T, F>(work: () => Promise<T>, failed: F): Promise<T | F> {
    const run = line.then(work).catch(() => failed)
    line = run
    return run
  }

  /** A clock set back would keep things for longer, so a time still to come counts as too old. */
  const tooOld = (at: number) => at > now() || now() - at > maxAgeMs

  const folderOf = (scope: Scope) => cipher.hash(labelOf(scope))

  async function makeRoom() {
    const all = await files.all()
    let total = 0
    const kept: SavedFile[] = []
    for (const file of all) {
      if (now() - file.changedAt > maxAgeMs) await files.remove(file.path)
      else {
        kept.push(file)
        total += file.size
      }
    }
    const rank = (file: SavedFile) => (file.path.includes(`/${DRAFT}-`) ? 1 : 0)
    kept.sort((a, b) => rank(a) - rank(b) || a.changedAt - b.changedAt)
    for (const file of kept) {
      if (total <= maxBytes) return
      await files.remove(file.path)
      total -= file.size
    }
  }

  /** Keeps the newest `most` files whose path starts with `kind`, the one just written among them. */
  async function keepNewest(kind: string, written: string, most: number) {
    const others = (await files.all()).filter(f => f.path.startsWith(kind) && f.path !== written)
    others.sort((a, b) => b.changedAt - a.changedAt)
    for (const file of others.slice(Math.max(0, most - 1))) await files.remove(file.path)
  }

  function open(scope: Scope): Saved {
    let closed = false
    const label = labelOf(scope)
    const place = async (name: string) => `${await folderOf(scope)}/${name}`
    const usable = (name: string) => !closed && NAME.test(name)
    return {
      read: (name, schema) =>
        queue(async () => {
          if (!usable(name)) return null
          const path = await place(name)
          const bytes = await files.read(path)
          if (!bytes) return null
          const text = await cipher.open(bytes, `${label}/${name}`)
          const record = text === null ? null : (JSON.parse(text) as { at: number; value: unknown })
          const value = record && !tooOld(record.at) ? schema.safeParse(record.value) : null
          if (!record || !value?.success) {
            await files.remove(path)
            return null
          }
          return closed ? null : { value: value.data, at: new Date(record.at) }
        }, null),
      write: (name, value, { most } = {}) =>
        queue(async () => {
          if (!usable(name)) return
          const path = await place(name)
          const text = JSON.stringify({ at: now(), value })
          if (text.length > MAX_RECORD_CHARS) return files.remove(path)
          await files.write(path, await cipher.seal(text, `${label}/${name}`))
          if (most !== undefined)
            await keepNewest(await place(`${name.split('-')[0]}-`), path, most)
          await makeRoom()
        }, undefined),
      remove: name =>
        queue(async () => {
          if (usable(name)) await files.remove(await place(name))
        }, undefined),
      folder: kind =>
        queue(async () => {
          const folder = await folderOf(scope)
          return closed ? null : files.address(folder, kind)
        }, null),
      close: () => {
        closed = true
      },
    }
  }

  return {
    open,
    /** Who was signed in last on this server, apart from what any organisation's folder holds. */
    person: (origin: string) => open(personScope(origin)),
    /** Deletes everything except these scopes' folders: other people's, and other organisations'. */
    keepOnly: (origin: string, scopes: readonly Scope[]) =>
      queue(async () => {
        const mine = new Set(await Promise.all([personScope(origin), ...scopes].map(folderOf)))
        for (const folder of await files.folders())
          if (!mine.has(folder)) await files.remove(folder)
      }, undefined),
    /** The key first: from then on nothing can be read, even if the app is stopped right there. */
    wipe: () =>
      queue(async () => {
        await cipher.dropKey().catch(() => {})
        await files.remove('')
      }, undefined),
  }
}
