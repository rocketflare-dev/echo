/**
 * What this person wrote and the server has not saved, in every conversation. Each is kept on the phone
 * before it is sent, so one the app was closed on is still there, marked not sent. Nothing here is ever
 * sent by itself: only `send` and `retry`, each a tap, make a request.
 */
import { type About, aboutSchema } from '@rocketflare/shared/ask-about/index'
import { personSchema } from '@rocketflare/shared/channels/index'
import type { Named } from '@rocketflare/shared/mentions/draft'
import type { Message } from '@rocketflare/shared/messages/index'
import {
  createLines,
  marked,
  stillUnsent,
  type Unsent as UnsentMessage,
} from '@rocketflare/shared/messages/outbox'
import { z } from 'zod'
import { bytesOf, type SendingFile, sendingFileSchema, uploadedId } from '../files/sending'
import { type Cannot, refusalOf } from './refusal'

/** A conversation, or a thread in it. */
export interface Place {
  channelId: string
  rootId: string | null
}

export interface Unsent extends Omit<UnsentMessage, 'files'>, Place {
  /** Their copies are in the app's own storage for as long as this is here. */
  files: SendingFile[]
  /** The message it asks Echo about. */
  about?: About
  /** Trying again cannot help. */
  cannot?: Cannot
}

/** One record, written anew each time the app opens: it stays for as long as the app is used. */
export const OUTBOX = 'draft-outbox'
/** The phone's store keeps no record above a million characters, and would forget this one whole. */
export const MOST_CHARS = 900_000

const unsentSchema = z.object({
  clientId: z.uuid(),
  channelId: z.uuid(),
  rootId: z.uuid().nullable(),
  body: z.string(),
  mentions: z.array(personSchema.pick({ id: true, name: true })),
  files: z.array(sendingFileSchema).default([]),
  createdAt: z.coerce.date(),
  reason: z.string().optional(),
  about: aboutSchema.optional().catch(undefined),
  cannot: z.enum(['left', 'never']).optional(),
})
/** One that another version of the app wrote differently does not take the rest with it. */
export const savedSchema = z.array(z.unknown()).transform(all =>
  all.flatMap((one): Unsent[] => {
    const { data } = unsentSchema.safeParse(one)
    return data ? [{ ...data, failed: true }] : []
  })
)

export interface OutboxOptions {
  /** What was kept, or nothing. */
  read(): Promise<Unsent[] | undefined>
  /** Resolves once it is on the phone, or could not be. */
  write(all: readonly Unsent[]): Promise<unknown>
  /** The server's id for it. Rejects when `signal` stops it, and as `post` does. */
  upload(
    file: SendingFile,
    place: Place,
    how: { signal: AbortSignal; onSent(bytes: number): void }
  ): Promise<string>
  /** Rejects with the server's `status`, or without one when nothing answered. */
  post(unsent: Unsent, fileIds: string[]): Promise<Message>
  /** Deletes their copies: they were sent, or are not to be. */
  drop(files: readonly SendingFile[]): void
  /** Deletes every copy but these. Asked once, when what was kept has been read. */
  keepOnly(files: readonly SendingFile[]): unknown
  saved(message: Message, unsent: Unsent): void
  refused(unsent: Unsent, cannot: Cannot): void
  newId(): string
}

export type Outbox = ReturnType<typeof createOutbox>
const lineOf = ({ channelId, rootId }: Place) => `${channelId}/${rootId ?? ''}`

/** One try at sending one message. */
interface Try {
  stop: AbortController
  /** How much of its files has gone, 0 to 1, while they are going. */
  gone?: number
}
const filesOf = (all: readonly Unsent[]) => all.flatMap(one => one.files)

export function createOutbox(options: OutboxOptions) {
  const { read, write, upload, post, drop, keepOnly, saved, refused, newId } = options
  let all: readonly Unsent[] = []
  let running = false
  let loaded: Promise<void> | undefined
  const listeners = new Set<() => void>()
  const watchers = new Set<() => void>()
  const inLine = createLines()
  /** The try each one is on. One that is taken out of line has none. */
  const tries = new Map<string, Try>()

  const change = (next: readonly Unsent[]) => {
    all = next
    for (const listener of listeners) listener()
  }
  /** After what was kept has been read, or it would be written over. */
  const keep = async () => {
    await loaded
    if (running) await write(all)
  }

  const taken = (clientIds: ReadonlySet<string>) => {
    const files = filesOf(all.filter(one => clientIds.has(one.clientId)))
    change(stillUnsent(all, clientIds))
    if (files.length) drop(files)
  }
  const patchFiles = (clientId: string, next: (file: SendingFile) => SendingFile) =>
    change(
      all.map(one => (one.clientId === clientId ? { ...one, files: one.files.map(next) } : one))
    )

  /** The server's ids for its files, sending those it does not have. */
  async function idsOf(one: Unsent, mine: Try): Promise<string[]> {
    const { clientId, files } = one
    const total = bytesOf(files)
    let before = 0
    const say = (gone: number | undefined) => {
      mine.gone = gone
      for (const watcher of watchers) watcher()
    }
    const ids: string[] = []
    try {
      for (const file of files) {
        let id = uploadedId(file)
        if (!id) {
          const already = before
          const onSent = (bytes: number) => say(Math.min(1, (already + bytes) / total))
          onSent(0)
          id = await upload(file, one, { signal: mine.stop.signal, onSent })
          if (mine.stop.signal.aborted) throw new Error('Stopped')
          const uploaded = { id, at: new Date() }
          patchFiles(clientId, now => (now.key === file.key ? { ...now, uploaded } : now))
          // The app may be closed at any moment, and the next try is not to send it again.
          void keep()
        }
        ids.push(id)
        before += file.sizeBytes
      }
      return ids
    } finally {
      say(undefined)
    }
  }

  async function deliver(one: Unsent, mine: Try): Promise<Message> {
    try {
      return await post(one, await idsOf(one, mine))
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== 'file_unavailable') throw error
      // The server tidied them away: from the copies here, once more.
      patchFiles(one.clientId, ({ uploaded: _, ...file }) => file)
      const files = one.files.map(({ uploaded: _, ...file }) => file)
      return post(one, await idsOf({ ...one, files }, mine))
    }
  }

  function attempt(clientId: string, kept: Promise<void>) {
    const mine: Try = { stop: new AbortController() }
    tries.set(clientId, mine)
    const current = () => running && tries.get(clientId) === mine
    const one = all.find(other => other.clientId === clientId)
    if (!one) return
    void inLine(lineOf(one), async () => {
      await kept
      if (!current()) return
      try {
        const message = await deliver(one, mine)
        if (!running) return
        tries.delete(clientId)
        // The message first, then this one goes: it is never missing in between.
        saved(message, one)
        taken(new Set([clientId]))
      } catch (error) {
        // Stopped by the person, who has been shown it.
        if (!current()) return
        const { reason, cannot } = refusalOf(error, one.body)
        // With no answer, those behind it wait as well, or they would arrive before it.
        const line = lineOf(one)
        const stopped = all.filter(
          other =>
            other.clientId === clientId || (!cannot && !other.failed && lineOf(other) === line)
        )
        for (const other of stopped) tries.delete(other.clientId)
        const ids = new Set(stopped.map(other => other.clientId))
        change(
          all.map(other =>
            other.clientId === clientId
              ? { ...other, failed: true, reason, cannot }
              : ids.has(other.clientId)
                ? { ...other, failed: true }
                : other
          )
        )
        if (cannot) refused(one, cannot)
      }
      await keep()
    })
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    all: () => all,

    /** How much of a message's files has gone, 0 to 1. Apart from `all`, which it would change many times a second. */
    watch(watcher: () => void) {
      watchers.add(watcher)
      return () => {
        watchers.delete(watcher)
      }
    },
    gone: (clientId: string) => tries.get(clientId)?.gone,

    /** Reads what was kept. The answer stops everything: whoever is next must not send this person's. */
    start() {
      running = true
      loaded ??= read()
        .catch(() => undefined)
        .then(kept => {
          const here = new Set(all.map(one => one.clientId))
          if (kept?.length) change([...stillUnsent(kept, here), ...all])
          keepOnly(filesOf(all))
        })
      void loaded.then(() => (all.length ? keep() : undefined))
      return () => {
        running = false
        for (const { stop } of tries.values()) stop.abort()
        tries.clear()
        change(all.map(one => (one.failed ? one : { ...one, failed: true })))
      }
    },

    /** Resolves once it is on the phone. `null`: there is no room for more until some are sent or deleted. */
    send(
      place: Place,
      body: string,
      mentions: Named[],
      files: SendingFile[] = [],
      about?: About
    ): Promise<void> | null {
      const { channelId, rootId } = place
      const clientId = newId()
      const one = {
        ...{ channelId, rootId, clientId, body, mentions, files },
        ...(about && { about }),
        createdAt: new Date(),
      }
      if (JSON.stringify([...all, one]).length > MOST_CHARS) return null
      const unsent = { ...one, failed: false }
      change([...all, unsent])
      const kept = keep()
      attempt(clientId, kept)
      return kept
    },

    /** Stops its files on their way. It waits here, not sent. */
    stop(clientId: string) {
      const mine = tries.get(clientId)
      // Past its files, the server may have it already.
      if (mine?.gone === undefined) return
      tries.delete(clientId)
      mine.stop.abort()
      change(marked(all, clientId, { failed: true, reason: undefined }))
      void keep()
    },

    /** The same `clientId`: a first try that did save is answered with that message. */
    retry(clientId: string) {
      const one = all.find(other => other.clientId === clientId)
      if (!one?.failed) return
      change(marked(all, clientId, { failed: false, reason: undefined, cannot: undefined }))
      attempt(clientId, keep())
    },

    /** Deleted by the person, or seen among the saved messages. */
    forget(clientIds: ReadonlySet<string>) {
      if (stillUnsent(all, clientIds).length === all.length) return
      for (const id of clientIds) {
        tries.get(id)?.stop.abort()
        tries.delete(id)
      }
      taken(clientIds)
      void keep()
    },
  }
}

export const unsentIn = (all: readonly Unsent[], place: Place) => {
  const line = lineOf(place)
  return all.filter(one => lineOf(one) === line)
}

/** `isMember`: someone who has joined again can try again. */
export const canRetry = ({ cannot }: Unsent, isMember: boolean) =>
  cannot === undefined || (cannot === 'left' && isMember)
