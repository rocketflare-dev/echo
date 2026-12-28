/** Why a message was not sent, in words, and whether trying again could help. Pure. */
import {
  DIRECT_MESSAGE_CLOSED,
  DIRECT_MESSAGE_CLOSED_WORDS,
} from '@rocketflare/shared/blocking/index'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { FileRefused, NotUploaded } from '../files/upload'

/** `left`: not until they are back in the channel. `never`: the same words are refused each time. */
export type Cannot = 'left' | 'never'

export interface Refusal {
  reason?: string
  cannot?: Cannot
}

const never = (reason: string): Refusal => ({ reason, cannot: 'never' })

/** `error` has the server's `status` and `code`, or neither when nothing answered. */
export function refusalOf(error: unknown, body: string): Refusal {
  const {
    status,
    code,
    unknownRoute,
    message = '',
  } = (error ?? {}) as {
    status?: number
    code?: string
    unknownRoute?: boolean
    message?: string
  }
  if (error instanceof NotUploaded) return { reason: message }
  // Nothing answered. An answer this app cannot read has no status either, and may have been a yes: the
  // next try is answered with the message the first one saved.
  if (status === undefined) return {}
  if (code === 'not_in_channel')
    return { cannot: 'left', reason: 'You are not in this channel any more.' }
  if (code === 'message_deleted') return never('The message you replied to was deleted.')
  if (code === DIRECT_MESSAGE_CLOSED) return never(DIRECT_MESSAGE_CLOSED_WORDS)
  if (unknownRoute) return { reason: message }
  if (status === 404) return never('This conversation is not open to you.')
  if (error instanceof FileRefused && [400, 413, 415, 422].includes(status))
    return never(
      status === 413 ? `${error.file} is too large.` : `The server did not accept ${error.file}.`
    )
  if (code === 'file_unavailable') return { reason: 'A file could not be attached.' }
  if ([400, 413, 422].includes(status))
    return never(
      body.length > MESSAGE_BODY_MAX
        ? 'It is too long.'
        : 'The server did not accept it. This app may need an update.'
    )
  if (status === 403 || status === 409 || status === 410) return never(message)
  if (status === 429) return { reason: 'Too many at once. Wait a moment.' }
  return {}
}
