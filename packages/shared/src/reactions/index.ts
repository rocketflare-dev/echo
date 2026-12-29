/**
 * Reactions: contracts. Served under `/api/messaging`:
 *
 *   PUT  /channels/:id/messages/:messageId/reactions   `setReactionSchema` → `messageSchema`
 *   GET  /channels/:id/messages/:messageId/reactions   → `reactionPeopleResponseSchema`
 *
 * People in the channel react; whoever can read it sees the reactions. Setting one twice changes
 * nothing. A reaction moves the message's `rev`, never its `seq`, so it marks nothing unread. Deleting
 * the message removes them; reacting to a deleted one is a 409 `message_deleted`.
 */
import { z } from 'zod'
import { nameInToken } from '../custom-emoji/index'

/** Different emoji on one message; one more is a 409 `too_many_reactions`. */
export const REACTIONS_PER_MESSAGE_MAX = 20
/** Names sent with each reaction; the GET has everyone. */
export const REACTION_NAMES_MAX = 10

/** One emoji, as the person sees it: a flag, a family and a skin tone each count as one. */
export const emojiSchema = z
  .string()
  .max(40)
  .refine(
    value =>
      /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(value) &&
      [...new Intl.Segmenter().segment(value)].length === 1,
    'Use one emoji'
  )

/** One of the workspace's own, as `:name:` (`../custom-emoji`). Adding one it does not have is a 409 `emoji_unknown`. */
export const EMOJI_UNKNOWN = 'emoji_unknown'
const ownEmojiSchema = z.string().refine(value => nameInToken(value) !== null, 'Use one emoji')

export const setReactionSchema = z.object({
  emoji: z.union([emojiSchema, ownEmojiSchema]),
  on: z.boolean(),
})
export type SetReaction = z.infer<typeof setReactionSchema>

/** One emoji on a message. In the order each emoji was first used. */
export const reactionSchema = z.object({
  emoji: z.string(),
  count: z.number().int(),
  mine: z.boolean(),
  /** The first few to react, for the tooltip. */
  names: z.array(z.string()).max(REACTION_NAMES_MAX),
})
export type Reaction = z.infer<typeof reactionSchema>

export const reactionPeopleResponseSchema = z.object({
  items: z.array(
    z.object({
      emoji: z.string(),
      people: z.array(
        z.object({ id: z.uuid(), name: z.string().nullable(), avatarUrl: z.string().nullable() })
      ),
    })
  ),
})
export type ReactionPeopleResponse = z.infer<typeof reactionPeopleResponseSchema>
