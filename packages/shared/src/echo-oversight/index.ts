/**
 * Owners reading what people ask in Ask Echo ("family mode"). Served under `/api/messaging`, to owners only:
 *
 *   GET  /echo-oversight                    → `echoOversightSchema`
 *   PUT  /echo-oversight                    `setEchoOversightSchema` → `echoOversightSchema`
 *   GET  /echo-oversight/people             → `echoRecordPeopleSchema`
 *   GET  /echo-oversight/people/:userId     `paginationQuerySchema` → `echoRecordPageSchema`
 *
 * - Off until an owner turns it on. Anyone else gets 403 `owners_only`: admins, and a visiting platform admin
 * - While it is on, each question in a person's own conversation with Echo (`../at-echo`), each edit of one and
 *   each answer is also written to a record. Owners read the record and never the conversation, so nothing from
 *   before is in it, and what the person clears or deletes stays in it
 * - Turning it off deletes every record. Turning it on emails every member, and `channelSchema.ownersRead` says
 *   so in the conversation for as long as it is on, unless an owner hides that line (`notice`)
 * - It holds text only: no files, and no list of an answer's sources
 * - No other direct message, private channel or @echo question is ever in it
 */
import { paginatedResponse } from '@rocketflare/kit-contracts/pagination'
import { z } from 'zod'
import { personSchema } from '../channels/index'
import { messageSchema } from '../messages/index'

/** The CASL subject. Owners `manage` it; the service asks the database for their role as well. */
/** Said in the conversation with Echo while `channelSchema.ownersRead`. */
export const OWNERS_READ = 'This workspace’s owners can read what you ask here and Echo’s answers.'

export const ECHO_OVERSIGHT_SUBJECT = 'EchoOversight'

export const echoOversightSchema = z.object({
  on: z.boolean(),
  /** When it was turned on; `null` while off. */
  since: z.coerce.date().nullable(),
  /** Who turned it on; `null` while off, and once they are gone. */
  by: z.string().nullable(),
  /** The conversation says so to the person in it. */
  notice: z.boolean(),
})
export type EchoOversight = z.infer<typeof echoOversightSchema>

export const setEchoOversightSchema = z.object({
  on: z.boolean(),
  /** Left out: as it is, and shown when this turns it on. */
  notice: z.boolean().optional(),
})
export type SetEchoOversight = z.infer<typeof setEchoOversightSchema>

/** Everyone with a record, the latest to ask first: at most the workspace's members, so it has no pages. */
export const echoRecordPeopleSchema = z.object({
  items: z.array(
    z.object({ person: personSchema, questions: z.number().int(), lastAt: z.coerce.date() })
  ),
})
export type EchoRecordPeople = z.infer<typeof echoRecordPeopleSchema>

export const echoRecordKindSchema = z.enum(['question', 'edit', 'answer'])
export type EchoRecordKind = z.infer<typeof echoRecordKindSchema>

/** One thread, oldest first. Its original is missing when that was asked before this was turned on. */
export const echoRecordThreadSchema = z.object({
  /** The original's id. */
  id: z.uuid(),
  entries: z.array(
    z.object({
      id: z.uuid(),
      /** The question it is or changed or, for an answer, Echo's reply. */
      messageId: z.uuid(),
      kind: echoRecordKindSchema,
      /** As it was written, marks and all. Empty when only files were sent. */
      body: z.string(),
      /** The people it mentions. */
      mentions: messageSchema.shape.mentions,
      at: z.coerce.date(),
    })
  ),
})
export type EchoRecordThread = z.infer<typeof echoRecordThreadSchema>

/** One person's threads, the last to be started first. */
export const echoRecordPageSchema = paginatedResponse(echoRecordThreadSchema).extend({
  /** `null`: nobody of this workspace. */
  person: personSchema.nullable(),
})
export type EchoRecordPage = z.infer<typeof echoRecordPageSchema>
