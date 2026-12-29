/**
 * What Echo notices in conversations, read by a small decision model: contracts (docs/design/signals-from-chat.md).
 * Served under `/api/messaging`:
 *
 *   GET  /noticing             any member but a guest → `noticingSchema`
 *   PUT  /noticing/workspace   owners and admins, `setWorkspaceNoticingSchema` → `noticingSchema`
 *   PUT  /noticing/mine        `setOwnNoticingSchema` → `noticingSchema`
 *
 * - A thread, or what is said outside threads, is read once quiet for `QUIET_MINUTES`, or at `UNREAD_MAX` messages
 *   not yet read (`../pause-reading`). One call to the model for each, and it answers typed questions: it writes nothing
 * - For Home (`../home`): every conversation, private channels and direct messages too, while `workspace.home` is on and at least
 *   one of its members has `mine.home` on. Decisions (`../decisions`) are looked for in each message of a public channel as it is sent
 *   (`../answered-before`), by the workspace's own decision model, while `workspace.decisions` is on
 * - Private text is read by Workers AI alone, never by a company added with a key
 * - Never read: Echo's answers, conversations with Echo, what one person alone may read, deleted messages
 * - What is found is kept as the message's id, never its words. An edited message is read again; a deleted one's finds go at once
 * - Turning `mine.home` off deletes what was found for that person, and `workspace.home` what was found for everyone. Everything is on until turned off
 */
import { z } from 'zod'

/** Query-key root, and the entity nudged when a switch is moved. */
export const MESSAGING_NOTICING_ENTITY = 'messaging:noticing'
/** The CASL subject of the workspace's switches. Owners and admins `manage` it. */
export const NOTICING_SUBJECT = 'Noticing'

/** How sure Echo must be before it answers from an earlier answer or a kept fact. What each asks for: `steps.ts` in earlier-answers. */
export const ANSWER_SURENESS = ['careful', 'balanced', 'eager'] as const
export const answerSurenessSchema = z.enum(ANSWER_SURENESS)
export type AnswerSureness = z.infer<typeof answerSurenessSchema>
/** The most of those answers one person gets in 24 hours: what the settings offer. */
export const ANSWERS_A_DAY = [5, 20, 50, 100] as const
export const ANSWERS_A_DAY_DEFAULT = 20

const workspaceNoticingSchema = z.object({
  /** Echo may read people's conversations for their Home. Off, it does for nobody, whatever they chose. */
  home: z.boolean(),
  /** Echo suggests decisions in public channels. */
  decisions: z.boolean(),
  /** Echo shows people an earlier answer (`../answered-before`). */
  earlierAnswers: z.boolean(),
  answerSureness: answerSurenessSchema,
  answersADay: z.number().int().min(1).max(100),
})
const ownNoticingSchema = z.object({
  /** Echo reads the caller's conversations for their Home. */
  home: z.boolean(),
  /** The caller is shown earlier answers, where the workspace has it on. */
  earlierAnswers: z.boolean(),
})
export const noticingSchema = z.object({
  /** A model to read for Home with is there. Without one nothing is read for it, whatever the switches say. */
  available: z.boolean(),
  workspace: workspaceNoticingSchema.extend({ mayChange: z.boolean() }),
  mine: ownNoticingSchema,
})
export type Noticing = z.infer<typeof noticingSchema>

export const setWorkspaceNoticingSchema = workspaceNoticingSchema.partial()
export type SetWorkspaceNoticing = z.infer<typeof setWorkspaceNoticingSchema>
export const setOwnNoticingSchema = ownNoticingSchema.partial()
export type SetOwnNoticing = z.infer<typeof setOwnNoticingSchema>

/** Said beside the person's own switch, and in the policies. */
export const HOME_READING_NOTICE =
  'Echo reads the conversations you are in, private channels and direct messages too, to find what you said you would do and what is waiting for an answer. Only you see what it finds.'

/** Read one thread, or with no `rootId` what a conversation says outside threads, if it is due. Safe to run twice. */
export const NOTICE_JOB = 'messaging.notice'
export const noticePayloadSchema = z.object({ channelId: z.uuid(), rootId: z.uuid().nullable() })
export type NoticePayload = z.infer<typeof noticePayloadSchema>
