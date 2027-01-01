/**
 * Reading what the server sends when it may be newer than this app, or older. Each thing in a list is
 * read by itself, so one that this app does not know takes nothing else down. The web app is always as new as
 * its server and reads the contracts as they are. Pure.
 */

import { aboutSchema } from '@rocketflare/shared/ask-about/index'
import { messageCardSchema } from '@rocketflare/shared/cards/index'
import {
  type Channel,
  channelKindSchema,
  channelListResponseSchema,
  channelMembersResponseSchema,
  channelSchema,
  type Person,
  peopleResponseSchema,
  personSchema,
} from '@rocketflare/shared/channels/index'
import { type MessageFile, messageFileSchema } from '@rocketflare/shared/files/index'
import {
  type GantryThing,
  gantryDoneSchema,
  gantryIssueSchema,
  gantryRepositorySchema,
  gantryStatusSchema,
  gantryStopSchema,
  gantryTaskSchema,
} from '@rocketflare/shared/gantry/index'
import { type Message, messageSchema } from '@rocketflare/shared/messages/index'
import { personPresenceSchema, statusSchema } from '@rocketflare/shared/presence/index'
import { type Reaction, reactionPeopleResponseSchema } from '@rocketflare/shared/reactions/index'
import { z } from 'zod'

export const UPDATE = 'Update Echo to see this'

/** A message as this phone read it. */
export type ReadMessage = Message & {
  /** `all`: this app cannot show it, and its text says so. `part`: something of it is missing. */
  newer?: 'all' | 'part'
  /** As the server sent it, for an app that can read it: it is what is saved. */
  raw?: unknown
}
const read = (message: Message) => message as ReadMessage
export const isUnknown = (message: Message) => read(message).newer === 'all'
export const isPartly = (message: Message) => read(message).newer === 'part'

/** What was sent, with what the phone has learnt since: how far its thread was read. */
export function rawOf(message: Message): unknown {
  const { raw } = read(message)
  if (typeof raw !== 'object' || raw === null) return message
  return message.thread ? { ...raw, thread: message.thread } : raw
}

type Raw = Record<string, unknown>
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** Those that can be read. */
const some = <T>(schema: z.ZodType<T>, value: unknown): T[] =>
  asList(value).flatMap(one => {
    const got = schema.safeParse(one)
    return got.success ? [got.data] : []
  })

const wordOr = (otherwise: string | null) => z.string().nullable().catch(otherwise)
const countOr = (otherwise: number) => z.number().int().catch(otherwise)

/** Without all of these it has no place among the others. */
const coreSchema = messageSchema.pick({
  id: true,
  channelId: true,
  rootId: true,
  seq: true,
  rev: true,
  createdAt: true,
})

const reactionSchema: z.ZodType<Reaction> = z.object({
  emoji: z.string(),
  count: z.number().int(),
  mine: z.boolean().catch(false),
  names: z.array(z.string()).catch([]),
})
const faceSchema = z.object({ id: z.uuid(), name: wordOr(null), avatarUrl: wordOr(null) })
const fileSchema: z.ZodType<MessageFile> = messageFileSchema.extend({
  width: z.number().int().nullable().catch(null),
  height: z.number().int().nullable().catch(null),
})
const namedSchema = z.object({ id: z.uuid(), name: wordOr(null) })
const { echo: echoSchema } = messageSchema.shape
const sourceSchema = echoSchema.unwrap().shape.sources.element
const {
  state: stateSchema,
  privateTo,
  services,
  ask: askSchema,
  mayStop,
} = echoSchema.unwrap().shape

function authorOf(author: unknown): Message['author'] {
  if (!isObject(author)) return null
  // Someone, whatever kind of someone: with no id of a person's they are only a name.
  const { id = '', ...face } = faceSchema.partial({ id: true }).parse({
    ...author,
    id: z.uuid().safeParse(author.id).data,
  })
  return { id, ...face }
}

/** An app of a kind that came after this phone is still no person. */
const appOf = ({ app }: Raw): Message['app'] =>
  isObject(app) ? { id: z.uuid().catch('').parse(app.id) } : undefined

function threadOf(thread: unknown, createdAt: Date): Message['thread'] {
  const got = z
    .object({
      replyCount: z.number().int(),
      lastSeq: z.number().int(),
      lastReplyAt: z.coerce.date().catch(createdAt),
      unread: z.boolean().catch(false),
      lastReadSeq: z.number().int().nullable().optional().catch(undefined),
      echoAt: z.number().int().optional().catch(undefined),
    })
    .safeParse(thread)
  return got.success ? { ...got.data, repliers: some(faceSchema, (thread as Raw).repliers) } : null
}

/** An update of it that this app understands may come later, and takes its place by its `rev`. */
export function readMessage(raw: unknown): ReadMessage | null {
  const whole = messageSchema.safeParse(raw)
  // Nobody can send an empty one: what it holds is in a part this app does not know.
  const isEmpty = ({ body, files, deletedAt, echo }: Message) =>
    !body.trim() && files.length === 0 && !deletedAt && !echo
  if (whole.success && !isEmpty(whole.data)) return whole.data

  const core = coreSchema.safeParse(raw)
  if (!core.success) return null
  const got = raw as Raw
  const { createdAt } = core.data
  const date = z.coerce.date()
  // Deleted at a time that cannot be read is still deleted.
  const deletedAt = got.deletedAt == null ? null : (date.safeParse(got.deletedAt).data ?? createdAt)
  const files = deletedAt ? [] : some(fileSchema, got.files)
  const state = isObject(got.echo) ? stateSchema.safeParse(got.echo.state).data : undefined
  const echo = isObject(got.echo)
    ? {
        state: state ?? ('answered' as const),
        sources: some(sourceSchema, got.echo.sources),
        privateTo: privateTo.safeParse(got.echo.privateTo).data,
        services: services.safeParse(got.echo.services).data,
        ask: askSchema.safeParse(got.echo.ask).data,
        mayStop: mayStop.safeParse(got.echo.mayStop).data,
      }
    : null
  const body = typeof got.body === 'string' ? got.body : ''
  const seen = body.trim() !== '' || files.length > 0 || state === 'thinking' || Boolean(echo?.ask)
  // What an older server does not send at all is not missing.
  const lost =
    (got.body !== undefined && typeof got.body !== 'string') ||
    asList(got.files).length > files.length ||
    (isObject(got.echo) && !state) ||
    asList(isObject(got.echo) && got.echo.sources).length > (echo?.sources.length ?? 0)
  const newer = deletedAt ? undefined : !seen ? 'all' : lost ? 'part' : undefined
  return {
    ...core.data,
    clientId: z.uuid().safeParse(got.clientId).data ?? core.data.id,
    author: authorOf(got.author),
    app: appOf(got),
    via: typeof got.via === 'string' ? got.via : undefined,
    // Its words are in `body` too, so without it nothing is missing.
    card: deletedAt ? undefined : messageCardSchema.safeParse(got.card).data,
    echo,
    body: deletedAt ? '' : newer === 'all' ? UPDATE : body,
    editedAt: got.editedAt == null ? null : (date.safeParse(got.editedAt).data ?? null),
    deletedAt,
    thread: threadOf(got.thread, createdAt),
    reactions: deletedAt ? [] : some(reactionSchema, got.reactions),
    files,
    mentions: some(namedSchema, got.mentions),
    about: aboutSchema.safeParse(got.about).data,
    raw,
    ...(newer && { newer }),
  }
}

/** A channel, or `newer` for a kind that came after this app. */
export function readChannelOf(raw: unknown): Channel | 'newer' | null {
  const whole = channelSchema.safeParse(raw)
  if (whole.success) return whole.data
  if (!isObject(raw)) return null
  if (typeof raw.kind === 'string' && !channelKindSchema.safeParse(raw.kind).success) return 'newer'
  const core = channelSchema
    .pick({ id: true, kind: true, name: true, isMember: true, lastSeq: true, lastReadSeq: true })
    .safeParse(raw)
  if (!core.success) return null
  const { isMember, lastSeq, lastReadSeq } = core.data
  const { shape } = channelSchema
  return {
    ...core.data,
    createdByUserId: shape.createdByUserId.catch(null).parse(raw.createdByUserId),
    createdAt: shape.createdAt.catch(new Date(0)).parse(raw.createdAt),
    canRemoveMembers: raw.canRemoveMembers === true,
    unread: shape.unread.catch(isMember && lastSeq > lastReadSeq).parse(raw.unread),
    unreadMentions: countOr(0).parse(raw.unreadMentions),
    canMentionChannel: raw.canMentionChannel === true,
    notify: shape.notify.catch('mentions').parse(raw.notify),
    withEcho: raw.withEcho === true,
    people: some(lenientPerson, raw.people),
    ownersRead: raw.ownersRead === true,
    pictureUrl: shape.pictureUrl.catch(undefined).parse(raw.pictureUrl),
    community: raw.community === true,
  }
}
const lenientPerson: z.ZodType<Person> = personSchema.extend({
  name: wordOr(null),
  email: z.string().catch(''),
  avatarUrl: wordOr(null),
})

/** This app is older than what it was sent. Its message is for a person. */
export class NewerThanApp extends Error {
  constructor() {
    super(UPDATE)
  }
}

/** A schema from a reader, which answers `null` for what it cannot read. */
const reads = <T>(reader: (raw: unknown) => T | null, schema: z.ZodType): z.ZodType<T> =>
  z.unknown().transform((raw, ctx) => {
    const got = reader(raw)
    if (got !== null) return got
    for (const { message, path } of schema.safeParse(raw).error?.issues ?? [])
      ctx.addIssue({ code: 'custom', message, path: [...path] })
    return z.NEVER
  })

export const messageReader = reads(readMessage, messageSchema)

export const channelReader: z.ZodType<Channel> = reads(raw => {
  const channel = readChannelOf(raw)
  if (channel === 'newer') throw new NewerThanApp()
  return channel
}, channelSchema)

/** The items that can be read. When there are some and none can, that is an error and no empty list. */
const itemsOf = <T>(reader: (raw: unknown) => T | null, schema: z.ZodType) =>
  z.array(z.unknown()).transform((all, ctx): T[] => {
    const items = all.flatMap(one => reader(one) ?? [])
    if (items.length > 0 || all.length === 0) return items
    for (const { message, path } of schema.safeParse(all[0]).error?.issues ?? [])
      ctx.addIssue({ code: 'custom', message, path: [0, ...path] })
    return z.NEVER
  })
const by =
  <T>(schema: z.ZodType<T>) =>
  (raw: unknown): T | null =>
    schema.safeParse(raw).data ?? null

export const pageReader = z.object({
  items: itemsOf(readMessage, messageSchema),
  hasOlder: z.boolean(),
  hasNewer: z.boolean(),
  rev: z.number().int(),
})
export const threadReader = pageReader.extend({ root: messageReader })

/** What cannot be read at all is passed over: its page shows the same, and what follows must still come. */
export const changesReader = z.object({
  items: z.array(z.unknown()).transform(all => all.flatMap(one => readMessage(one) ?? [])),
  rev: z.number().int(),
  reset: z.boolean().default(false),
})

/** What sending or editing answers, apart from the people it did not reach. */
export function readSent(raw: unknown) {
  return {
    message: messageReader.parse(raw),
    notInChannel: some(namedSchema, isObject(raw) ? raw.notInChannel : undefined),
  }
}

export const channelListReader = z.object({
  items: z.array(z.unknown()).transform((all, ctx): Channel[] => {
    const read = all.map(readChannelOf)
    if (all.length > 0 && read.every(one => one === null))
      for (const { message, path } of channelListResponseSchema.safeParse({ items: all }).error
        ?.issues ?? [])
        ctx.addIssue({ code: 'custom', message, path: path.slice(1) })
    return read.filter(one => one !== null && one !== 'newer')
  }),
})

const { element: memberSchema } = channelMembersResponseSchema.shape.items
export const membersReader = z.object({
  items: itemsOf(
    by(
      memberSchema.extend({
        name: wordOr(null),
        email: z.string().catch(''),
        avatarUrl: wordOr(null),
        isCreator: z.boolean().catch(false),
      })
    ),
    memberSchema
  ),
})
const { element: someoneSchema } = peopleResponseSchema.shape.items
export const peopleReader = z.object({ items: itemsOf(by(lenientPerson), someoneSchema) })

const { element: reactedSchema } = reactionPeopleResponseSchema.shape.items
export const whoReactedReader = z.object({
  items: itemsOf(
    by(
      z.object({
        emoji: z.string(),
        people: z.array(z.unknown()).transform(people => some(faceSchema, people)),
      })
    ),
    reactedSchema
  ),
})

const hitSchema = z.object({
  kind: z.string(),
  title: z.string(),
  snippet: wordOr(null),
  ref: z.string(),
  href: z.string(),
})
/** Only what a result shows and opens: how it was ranked is not this app's to read. */
export const searchReader = z.object({ items: itemsOf(by(hitSchema), hitSchema) })

/** Only a web address is opened, whatever was sent. */
const linkSchema = z
  .url({ protocol: /^https?$/ })
  .nullable()
  .catch(null)
export const policiesReader = z.object({
  privacyUrl: linkSchema,
  termsUrl: linkSchema,
  deleteAccountUrl: linkSchema,
})
/** What is agreed to is sent back as it came, so all of it has to be readable. */
export const agreementReader = z.object({
  policies: policiesReader,
  needed: z.boolean(),
  agreedBefore: z.boolean().catch(false),
  termsVersion: z.string(),
  aiCompany: z.string().min(1),
})
export type ReadAgreement = z.infer<typeof agreementReader>

export const blocksReader = z.object({ items: itemsOf(by(lenientPerson), personSchema) })

const readStatus = statusSchema.nullable().catch(null)
/** Someone whose status this app cannot read is still active or away. */
export const personPresenceReader = personPresenceSchema.extend({ status: readStatus })
export const presenceReader = z.object({
  mine: z.object({ hidden: z.boolean(), status: readStatus }),
  items: z.unknown().transform(value => some(personPresenceReader, value)),
})

const ownEmojiSchema = z.object({ id: z.uuid(), name: z.string() })
export type OwnEmoji = z.infer<typeof ownEmojiSchema>
export const emojiReader = z.object({
  items: z.unknown().transform(value => some(ownEmojiSchema, value)),
})

const workspacesSchema = z.array(z.object({ id: z.string(), name: z.string() }))
/** A reason this app does not know still refuses. */
export const deletionReader = z.object({
  refused: z.string().nullable(),
  handOver: workspacesSchema,
  alone: workspacesSchema,
  leaves: workspacesSchema,
})
export type ReadDeletion = z.infer<typeof deletionReader>

/** A state this app does not know offers nothing. */
export const gantryStatusReader = gantryStatusSchema.extend({
  state: gantryStatusSchema.shape.state.catch('off'),
})
const { element: decisionSchema } = gantryStopSchema.shape.decisions
/** With a stop that cannot be read the task is not shown at all: its buttons would pass over a question. */
const gantryThingReader = z.discriminatedUnion('kind', [
  gantryTaskSchema.extend({
    state: gantryTaskSchema.shape.state.catch('other'),
    stop: gantryStopSchema
      .extend({ decisions: z.array(z.unknown()).transform(all => some(decisionSchema, all)) })
      .nullable(),
  }),
  gantryIssueSchema,
  gantryRepositorySchema,
])
/** One for each link, in order. Null for one that this app cannot read, too. */
export const gantryLinksReader = z.object({
  things: z
    .array(z.unknown())
    .transform(all => all.map((one): GantryThing | null => by(gantryThingReader)(one))),
})
/** What was done is done, whatever this app makes of the answer. */
export const gantryDoneReader = gantryDoneSchema.catch({ taskUrl: null })
