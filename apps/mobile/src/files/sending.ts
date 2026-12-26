/** A file on its way to the server: chosen, copied into the app's own storage, then uploaded. Pure. */
import {
  MESSAGE_FILE_MAX_BYTES,
  type MessageFile,
  UNSENT_FILE_HOURS,
} from '@rocketflare/shared/files/index'
import { z } from 'zod'

const HOUR_MS = 3_600_000
/** The server deletes an upload that no message has after `UNSENT_FILE_HOURS`: not left to the last one. */
const FRESH_MS = (UNSENT_FILE_HOURS - 4) * HOUR_MS
/** What may wait on one phone, in every message together. */
export const MOST_WAITING_BYTES = 5 * MESSAGE_FILE_MAX_BYTES

export const sendingFileSchema = z.object({
  /** What it is called in the app's own storage. */
  key: z.uuid(),
  name: z.string(),
  contentType: z.string(),
  sizeBytes: z.number().int(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  /** The server has it, though maybe not in a message yet: a retry names the same one. */
  uploaded: z.object({ id: z.uuid(), at: z.coerce.date() }).optional(),
})
export type SendingFile = z.infer<typeof sendingFileSchema>

/** The server's id for it, unless it may have been deleted since. */
export function uploadedId({ uploaded }: SendingFile, now = Date.now()): string | undefined {
  if (!uploaded) return undefined
  const age = now - uploaded.at.getTime()
  return age >= 0 && age < FRESH_MS ? uploaded.id : undefined
}

export const bytesOf = (files: readonly Pick<SendingFile, 'sizeBytes'>[]) =>
  files.reduce((sum, file) => sum + file.sizeBytes, 0)

/** To draw it as a message's file, before it is one. */
export const asShown = ({ key, name, contentType, sizeBytes, width, height }: SendingFile) =>
  ({ id: key, name, contentType, sizeBytes, width, height }) satisfies MessageFile
