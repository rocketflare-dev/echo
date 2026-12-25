/**
 * "Ann is typing…": contracts. `POST /api/messaging/channels/:id/typing` says the caller is writing there, for
 * people in the channel only. It is passed on to the others in the channel and stored nowhere. Nothing of what
 * is being written is sent.
 */
import { z } from 'zod'

/** `rootId`: writing in that thread, not in the channel itself. */
export const typingSchema = z.object({ rootId: z.uuid().nullable().default(null) })
export type Typing = z.infer<typeof typingSchema>

/** What the nudge of `MESSAGING_TYPING_ENTITY` carries. */
export const typingHintSchema = z.object({
  channelId: z.uuid(),
  rootId: z.uuid().nullable(),
  person: z.object({ id: z.uuid(), name: z.string().nullable() }),
})
export type TypingHint = z.infer<typeof typingHintSchema>

/** Someone still writing says so again after this long, */
export const TYPING_AGAIN_MS = 5000
/** and is shown for this long after they last did. */
export const TYPING_SHOWN_MS = 8000
