/** What a link to a conversation asks for. Anyone can write a link, so nothing in it is trusted. */
import { messageHref } from '@rocketflare/shared/search/index'
import { z } from 'zod'

/** In the place of an id: the person's own conversation with Echo, whose id is asked for. */
export const ECHO = 'echo'

const placeSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)

export interface Asked {
  /** `null`: no conversation has this id. */
  id: string | null
  /** The `seq` of the message to open at: in the thread, when there is one. */
  target?: number
  thread?: string
}

/** From the route's parameters. What does not hold is left out, as the web app does. */
export function askedFor(params: Readonly<Record<string, unknown>>): Asked {
  const { id, message, thread } = params
  return {
    id: id === ECHO ? ECHO : (z.uuid().safeParse(id).data ?? null),
    target: typeof message === 'string' ? placeSchema.safeParse(message).data : undefined,
    thread: z.uuid().safeParse(thread).data,
  }
}

/** The web app's page of a conversation, of one of its messages, or of a thread in it. */
export function pageOf(channelId: string, { target, thread }: Omit<Asked, 'id'> = {}): string {
  if (target !== undefined) return messageHref({ channelId, rootId: thread ?? null, seq: target })
  return `/channels/${channelId}${thread ? `?thread=${thread}` : ''}`
}
