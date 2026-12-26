/** One file to the server, in the kit's three steps: ask, send the bytes, confirm. Pure. */
import {
  type CreateUploadResponse,
  createUploadResponseSchema,
} from '@rocketflare/kit-contracts/uploads'
import { MESSAGE_FILE_TARGET } from '@rocketflare/shared/files/index'
import { z } from 'zod'
import { type Address, routes, to } from '../server/routes'
import type { SendingFile } from './sending'

export interface UploadServer {
  /** Its copy is still on the phone. */
  has(file: SendingFile): Promise<boolean>
  /** With the session. Rejects with the server's `status` and `code`, or without when nothing answered. */
  post(path: Address<'POST'>, body?: unknown): Promise<unknown>
  /**
   * The bytes, to an address that is its own credential and may be another company's: never with the
   * session. Answers the status.
   */
  put(ticket: CreateUploadResponse, file: SendingFile, how: HowUpload): Promise<number>
}

export interface HowUpload {
  signal: AbortSignal
  /** The bytes that have gone. */
  onSent(bytes: number): void
}

/** It did not arrive. Another try may do it. */
export class NotUploaded extends Error {}

/** Why the server does not take it. */
export class FileRefused extends Error {
  constructor(
    readonly file: string,
    readonly status: number,
    message: string,
    readonly code?: string
  ) {
    super(message)
  }
}

const notUploaded = (name: string) => new NotUploaded(`${name} did not upload.`)

function refused(error: unknown, name: string): Error {
  const { status, code, message } = (error ?? {}) as FileRefused
  return status === undefined ? notUploaded(name) : new FileRefused(name, status, message, code)
}

/** The server's id for it. */
export async function uploadFile(
  { has, post, put }: UploadServer,
  file: SendingFile,
  channelId: string,
  how: HowUpload
): Promise<string> {
  const { name, contentType, sizeBytes: size, width, height } = file
  if (!(await has(file))) throw new FileRefused(name, 410, `${name} is not on this phone any more.`)
  const pixels = width && height ? { width, height } : {}
  const answer = await post(to(routes.upload), {
    target: MESSAGE_FILE_TARGET,
    name,
    contentType,
    size,
    fields: { channelId, name, ...pixels },
  }).catch(error => {
    throw refused(error, name)
  })
  const ticket = createUploadResponseSchema.parse(answer)
  if (how.signal.aborted) throw notUploaded(name)
  const status = await put(ticket, file, how).catch(() => 0)
  if (status < 200 || status > 299) throw notUploaded(name)
  const confirmed = await post(to(routes.confirmUpload, { id: ticket.uploadId })).catch(error => {
    const said = refused(error, name)
    // Any other refusal is of this upload and not of the file: it is asked for anew.
    throw said instanceof FileRefused && said.code === 'not_in_channel' ? said : notUploaded(name)
  })
  return z.object({ id: z.uuid() }).parse(confirmed).id
}
