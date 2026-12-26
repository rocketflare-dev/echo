/** One screen's data: from the server, or what was saved of it when there is no connection. */
import type { z } from 'zod'
import { ApiError, OfflineError } from '../errors'
import type { Saved } from './store'

export interface Loaded<T> {
  data: T
  /** When it was saved. Null: it has just come from the server. */
  savedAt: Date | null
}

export interface LoadOptions<T> {
  saved: Saved | null
  /** Whether the server says, after the answer came, that this is still the same person. */
  confirm(): Promise<boolean>
  name: string
  schema: z.ZodType<T>
  ask(): Promise<T>
  /** What to keep of it: all, unless something must not be. */
  keep?(data: T): T
}

export async function loadSaved<T>(options: LoadOptions<T>): Promise<Loaded<T>> {
  const { saved, confirm, name, schema, ask, keep = data => data } = options
  try {
    const data = await ask()
    // `saved` is closed by then if it was somebody else, or another organisation.
    void confirm().then(sure => (sure ? saved?.write(name, keep(data)) : undefined))
    return { data, savedAt: null }
  } catch (error) {
    if (error instanceof ApiError && !error.unknownRoute && [403, 404].includes(error.status))
      void saved?.remove(name)
    if (!(error instanceof OfflineError)) throw error
    const record = await saved?.read(name, schema)
    if (!record) throw error
    return { data: record.value, savedAt: record.at }
  }
}
