/**
 * A card: what an app may put in a message beside words (docs/app/apps.md). Contracts.
 *
 * - Only `text` reads the marks of a message (`../messages/format`). Everything else is shown as it was written
 * - Links are `https` and are only opened. No picture from another site: every reader's browser would ask for it
 * - A field a newer SDK sends and this server does not know is left out, an unknown tone is `neutral`, and an unknown
 *   icon none
 * - `waiting` says that the card needs somebody: Home lists it until the app sends the card without it (`../home`)
 * - The message's `body` always holds the same words (`./text`), for whatever draws no card: a phone, a
 *   notification, search
 */
import { z } from 'zod'

export const CARD_TITLE_MAX = 200
export const CARD_TEXT_MAX = 3000
export const CARD_FIELDS_MAX = 10
export const CARD_ACTIONS_MAX = 5
export const CARD_URL_MAX = 1000

/** `info`: under way. `done`: finished for good, as a merged pull request is. */
export const CARD_TONES = ['good', 'warning', 'bad', 'info', 'done', 'neutral'] as const
export type CardTone = (typeof CARD_TONES)[number]

/** Pictures of ours, by name: a card's own beside its title, and a field's in place of its name. */
export const CARD_ICONS = [
  'alert',
  'branch',
  'bug',
  'build',
  'calendar',
  'chart',
  'check',
  'clock',
  'comment',
  'commit',
  'company',
  'deploy',
  'document',
  'draft',
  'issue',
  'merge',
  'money',
  'person',
  'priority',
  'project',
  'pull-request',
  'release',
  'repository',
  'search',
  'security',
  'server',
  'tag',
  'team',
] as const
export type CardIcon = (typeof CARD_ICONS)[number]

/** One that is not known, from a newer SDK or a newer server, is none. */
const iconSchema = z.enum(CARD_ICONS).optional().catch(undefined)

/** On one line, with nothing that reorders or hides what is around it. */
const line = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform(text =>
      text.replace(/[\p{Cc}\p{Zl}\p{Zp}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim()
    )
    .pipe(z.string().min(1).max(max))

export const cardUrlSchema = z
  .url({ protocol: /^https$/ })
  .max(CARD_URL_MAX)
  .refine(value => {
    const url = URL.parse(value)
    return !!url && !url.username && !url.password
  }, 'An address with no name or password in it')

const statusSchema = z.object({
  label: z.string(),
  tone: z.enum(CARD_TONES).catch('neutral'),
})
const fieldSchema = z.object({
  name: z.string(),
  value: z.string(),
  url: z.string().optional(),
  icon: iconSchema,
})
const actionSchema = z.object({ label: z.string(), url: z.string() })

/** As it is kept, and as readers get it. */
export const cardSchema = z.object({
  icon: iconSchema,
  source: z.object({ name: z.string(), url: z.string().optional() }).optional(),
  title: z.string().optional(),
  url: z.string().optional(),
  text: z.string().optional(),
  status: statusSchema.optional(),
  fields: z.array(fieldSchema),
  actions: z.array(actionSchema),
  /** It needs somebody. Absent: it does not, or no longer does. */
  waiting: z.boolean().optional(),
})
export type Card = z.infer<typeof cardSchema>

/** As an app sends it. */
export const newCardSchema = z
  .object({
    icon: iconSchema,
    /** What it is about, before the title: a repository, a project, a team. */
    source: z.object({ name: line(200), url: cardUrlSchema.optional() }).optional(),
    title: line(CARD_TITLE_MAX).optional(),
    /** Where the title leads. */
    url: cardUrlSchema.optional(),
    text: z.string().trim().max(CARD_TEXT_MAX).optional(),
    status: z
      .object({ label: line(40), tone: z.enum(CARD_TONES).catch('neutral').default('neutral') })
      .optional(),
    fields: z
      .array(
        z.object({
          name: line(80),
          value: line(500),
          url: cardUrlSchema.optional(),
          icon: iconSchema,
        })
      )
      .max(CARD_FIELDS_MAX)
      .default([]),
    actions: z
      .array(z.object({ label: line(60), url: cardUrlSchema }))
      .max(CARD_ACTIONS_MAX)
      .default([]),
    /** It needs somebody. Sent with the post's `key`, by which the card is settled later. */
    waiting: z.boolean().optional(),
  })
  .refine(card => Boolean(card.title || card.text || card.fields.length), {
    message: 'Give the card a title, some text or a field',
  })
export type NewCard = z.input<typeof newCardSchema>

/** A card in a message. `above`: the words the app wrote over it, with marks. */
export const messageCardSchema = cardSchema.extend({ above: z.string().optional() })
export type MessageCard = z.infer<typeof messageCardSchema>
