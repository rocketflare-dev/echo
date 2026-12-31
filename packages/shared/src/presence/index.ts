/**
 * Who is active, and what people say they are doing: contracts. Served under `/api/messaging`:
 *
 *   GET   /presence          → `presenceSchema`: the caller's own, and everyone with something to show
 *   POST  /presence/active   → 204: the caller is using Echo now
 *   PUT   /presence/hidden   `setHiddenSchema` → `ownPresenceSchema`
 *   PUT   /presence/status   `setStatusSchema` → `ownPresenceSchema`
 *
 * Everyone in the workspace sees it; a guest, of the people they share a conversation with alone. Someone
 * who appears offline is told of as anyone away is: nobody can tell the two apart, admins included, and
 * the server keeps no time for them.
 */
import { z } from 'zod'
import { emojiSchema } from '../reactions/index'

/** Query-key root, and the entity nudged with a `PresenceHint`. Without one, everything is read again. */
export const MESSAGING_PRESENCE_ENTITY = 'messaging:presence'

/** Someone is active for this long after they last used Echo, */
export const ACTIVE_MS = 10 * 60_000
/** and a page in use says so again after this long. */
export const ACTIVE_AGAIN_MS = 4 * 60_000
/**
 * The others are told when someone becomes active and when they stop, and not in between. What they are told holds
 * for this long, should the word that they stopped never come; someone active for longer is told of again.
 */
export const TOLD_MS = 60 * 60_000

/** Look whether someone the others were told is active still is. It ends itself once they are away. Safe to run twice. */
export const CHECK_ACTIVE_JOB = 'messaging.check-active'
export const checkActivePayloadSchema = z.object({
  tenantId: z.uuid(),
  userId: z.uuid(),
  /** What the others had been told when this was asked for. Told something else since, there is nothing to look at. */
  toldUntil: z.iso.datetime(),
})
export type CheckActivePayload = z.infer<typeof checkActivePayloadSchema>

export const STATUS_TEXT_MAX = 100
/** For words with no emoji of their own. */
export const STATUS_EMOJI = '💬'

export const statusSchema = z.object({
  emoji: z.string(),
  text: z.string(),
  /** It ends then by itself. `null`: when they clear it. */
  until: z.coerce.date().nullable(),
})
export type Status = z.infer<typeof statusSchema>

export const personPresenceSchema = z.object({
  userId: z.uuid(),
  /**
   * Milliseconds to show them as active for, unless told sooner that they are away; so a clock that is wrong does not
   * matter. 0: away.
   */
  activeFor: z.number().int().min(0),
  status: statusSchema.nullable(),
})
export type PersonPresence = z.infer<typeof personPresenceSchema>

export const ownPresenceSchema = z.object({
  /** They appear offline. */
  hidden: z.boolean(),
  status: statusSchema.nullable(),
})
export type OwnPresence = z.infer<typeof ownPresenceSchema>

export const presenceSchema = z.object({
  mine: ownPresenceSchema,
  /** Anyone absent is away, and says nothing. */
  items: z.array(personPresenceSchema),
})
export type Presence = z.infer<typeof presenceSchema>

export const presenceHintSchema = z.object({ person: personPresenceSchema })
export type PresenceHint = z.infer<typeof presenceHintSchema>

export const setHiddenSchema = z.object({ hidden: z.boolean() })
export type SetHidden = z.infer<typeof setHiddenSchema>

/** `status: null` clears it. */
export const setStatusSchema = z.object({
  status: z
    .object({
      emoji: emojiSchema.nullable().default(null),
      text: z
        .string()
        .transform(value => value.replace(/\s+/g, ' ').trim())
        .pipe(z.string().max(STATUS_TEXT_MAX)),
      until: z.coerce.date().nullable().default(null),
    })
    .refine(({ emoji, text }) => emoji !== null || text !== '', 'Write a status or choose an emoji')
    .nullable(),
})
export type SetStatus = z.input<typeof setStatusSchema>
