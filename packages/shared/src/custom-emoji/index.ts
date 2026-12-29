/**
 * The workspace's own emoji (docs/app/custom-emoji.md): contracts. Served under `/api/messaging`:
 *
 *   GET    /emoji                 → `customEmojiListSchema`: all of them, by name
 *   GET    /emoji/:id/picture     → its bytes. An id is never reused, so a browser may keep them
 *   POST   /emoji                 `addEmojiSchema` → `addedEmojiSchema`
 *   DELETE /emoji/:id             → 204
 *   POST   /emoji/slack/list      `slackListSchema` → `slackEmojiListSchema`
 *   POST   /emoji/slack/import    `slackImportSchema` → `addedEmojiSchema`
 *
 * - Any member adds them. A person removes those they added; owners and admins remove any: else 403
 *   `emoji_not_yours`. A guest uses them and does neither, and is not told who added one
 * - One in a message is its name between colons, plain text in the body: whatever cannot draw it (a phone, a
 *   notification, Echo) shows the name, and so does everything once it is removed. As a reaction it is the same
 *   text in `emoji` (`../reactions`): only one the workspace has now may be added, any may be taken back
 * - A standard emoji keeps its name: nobody can make `:tada:` something else
 * - Each picture sent is added or refused by itself, and the answer says which. One bad picture refuses no other
 * - The Slack token is used for one request. It is never kept, logged or sent back
 */
import { z } from 'zod'

export const EMOJI_NOT_YOURS = 'emoji_not_yours'
export const EMOJI_MEMBERS_ONLY = 'emoji_members_only'
/** Slack refused the token, or it lacks `emoji:read`. */
export const SLACK_REFUSED = 'slack_refused'
/** Slack did not answer, or not in time. */
export const SLACK_UNREACHABLE = 'slack_unreachable'

/** In one workspace. */
export const CUSTOM_EMOJI_MAX = 5_000
export const EMOJI_NAME_MIN = 2
export const EMOJI_NAME_MAX = 50
/** One picture. */
export const EMOJI_MAX_BYTES = 512 * 1024
/** The browser makes a still picture no bigger than this, each way. It is drawn far smaller. */
export const EMOJI_PIXELS = 128
/** In one request, which holds 1 MB at most. */
export const EMOJI_BATCH_MAX = 20
export const EMOJI_BATCH_CHARS = 900_000
/** Read from one zip. */
export const EMOJI_ZIP_MAX = 1_000

export const EMOJI_TYPES = ['image/png', 'image/gif', 'image/jpeg', 'image/webp'] as const

/** The query-key root, and the entity nudged to the workspace when one is added or removed. */
export const CUSTOM_EMOJI_ENTITY = 'messaging:emoji'

const NAME = '[a-z0-9][a-z0-9_+-]{1,49}'

export const emojiNameSchema = z
  .string()
  .regex(new RegExp(`^${NAME}$`), 'Use 2 to 50 small letters, numbers, _, - or +')

export const customEmojiSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** Who added it. Null once their account is gone, and to a guest. */
  addedBy: z.object({ id: z.uuid(), name: z.string().nullable() }).nullable(),
  /** The caller may remove it. */
  canRemove: z.boolean(),
})
export type CustomEmoji = z.infer<typeof customEmojiSchema>

export const customEmojiListSchema = z.object({
  items: z.array(customEmojiSchema),
  /** The caller may add more. */
  canAdd: z.boolean(),
})
export type CustomEmojiList = z.infer<typeof customEmojiListSchema>

/** Names are checked one by one, so that a bad one is refused by itself. */
export const addEmojiSchema = z
  .object({
    items: z
      .array(z.object({ name: z.string().max(200), data: z.base64() }))
      .min(1)
      .max(EMOJI_BATCH_MAX),
  })
  .refine(
    ({ items }) => items.reduce((sum, one) => sum + one.data.length, 0) <= EMOJI_BATCH_CHARS,
    'Send fewer pictures at once'
  )
export type AddEmoji = z.infer<typeof addEmojiSchema>

export const EMOJI_REFUSALS = [
  'bad_name',
  'standard_name',
  'name_taken',
  'not_a_picture',
  'too_large',
  /** Slack did not give the picture. */
  'not_fetched',
  'workspace_full',
] as const
export type EmojiRefusal = (typeof EMOJI_REFUSALS)[number]

/** Why one was refused, in words. */
export const REFUSED: Record<EmojiRefusal, string> = {
  bad_name: 'Use 2 to 50 small letters, numbers, _, - or +',
  standard_name: 'A standard emoji has this name',
  name_taken: 'This name is taken',
  not_a_picture: 'Not a PNG, GIF, JPEG or WebP picture',
  too_large: 'Over 512 KB',
  not_fetched: 'Slack did not send this picture',
  workspace_full: 'This workspace has as many emoji as it can hold',
}

/** One for each picture sent, in the same order. `refused` is null when it was added. */
export const addedEmojiSchema = z.object({
  items: z.array(z.object({ name: z.string(), refused: z.enum(EMOJI_REFUSALS).nullable() })),
})
export type AddedEmoji = z.infer<typeof addedEmojiSchema>

export const slackListSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^xox[a-z]-[A-Za-z0-9-]{10,500}$/, 'This is not a Slack token'),
})
export type SlackList = z.infer<typeof slackListSchema>

/** Where Slack keeps the pictures. Nothing else is ever fetched. */
export const SLACK_EMOJI_HOSTS: readonly string[] = ['emoji.slack-edge.com', 'a.slack-edge.com']

export const slackPictureUrlSchema = z.url().refine(value => {
  const url = URL.parse(value)
  return (
    url?.protocol === 'https:' &&
    SLACK_EMOJI_HOSTS.includes(url.hostname) &&
    !url.port &&
    !url.username
  )
}, 'Not a Slack emoji')

export const slackEmojiListSchema = z.object({
  /** `name` is as Echo would have it. An alias is one of its own. */
  items: z.array(z.object({ name: z.string(), url: z.string() })),
  /** Left out: another name for a standard emoji, or a picture kept somewhere else. */
  left: z.number().int(),
})
export type SlackEmojiList = z.infer<typeof slackEmojiListSchema>

export const slackImportSchema = z.object({
  items: z
    .array(z.object({ name: z.string().max(200), url: slackPictureUrlSchema }))
    .min(1)
    .max(EMOJI_BATCH_MAX),
})
export type SlackImport = z.infer<typeof slackImportSchema>

export const emojiPictureUrl = (id: string) => `/api/messaging/emoji/${id}/picture`

/** As a person writes it. */
export const emojiToken = (name: string) => `:${name}:`

const TOKEN = new RegExp(`^:(${NAME}):$`)
/** The name in `:name:`, when the text is that alone. */
export const nameInToken = (text: string) => TOKEN.exec(text)?.[1] ?? null

/**
 * The name a file or a Slack emoji would have: `Party Parrot (1).gif` is `party-parrot-1`. It may still be too
 * short, too long, or nothing at all.
 */
export const nameFrom = (words: string) =>
  words
    .replace(/^.*[/\\]/, '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9_+-]+/g, '-')
    .replace(/^[^a-z0-9]+|-+$/g, '')

export type EmojiPart<T> = string | { name: string; emoji: T }

/**
 * Text with each `:name:` that `find` knows taken out of it. A letter or number touching the colons makes it
 * something else, such as a time.
 */
export function splitEmoji<T>(text: string, find: (name: string) => T | undefined): EmojiPart<T>[] {
  if (!text.includes(':')) return [text]
  const parts: EmojiPart<T>[] = []
  const names = new RegExp(`(?<![\\p{L}\\p{N}]):(${NAME}):(?![\\p{L}\\p{N}])`, 'gu')
  let from = 0
  for (let match = names.exec(text); match; match = names.exec(text)) {
    const name = match[1] as string
    const emoji = find(name)
    if (emoji === undefined) {
      // Its last colon may open the next one.
      names.lastIndex = match.index + 1
      continue
    }
    if (match.index > from) parts.push(text.slice(from, match.index))
    parts.push({ name, emoji })
    from = names.lastIndex
  }
  if (from < text.length) parts.push(text.slice(from))
  return parts
}
