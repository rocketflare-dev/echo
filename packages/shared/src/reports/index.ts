/**
 * Reporting a message, an answer of Echo's or a person. Served under `/api/messaging`:
 *
 *   POST  /reports               `createReportSchema` → 201 `reportReceiptSchema` (200: they had reported it already)
 *   GET   /reports               `reportsQuerySchema` → `reportPageSchema`: owners and admins
 *   POST  /reports/:id/settle    `settleReportSchema` → `reportSchema`: owners and admins
 *
 * and, for whoever runs this copy of Echo (platform admins), over every workspace:
 *
 *   GET   /api/admin/reports              `reportsQuerySchema` → `adminReportPageSchema`
 *   POST  /api/admin/reports/:id/settle   `settleReportSchema` → `adminReportSchema`
 *
 * - A person reports what they can read, and never themselves. The report keeps a copy of that one message, as
 *   it was, because they chose to send it. It opens nothing else: not the conversation, its name or its files
 * - A report about an owner or admin is not in that person's list, and is a 404 to them
 * - Whoever it is about is never told, and no answer to them says who reported
 * - `remove_message` deletes the message, in a private conversation too: the report is what allows it
 * - A report is deleted `REPORT_KEPT_DAYS` after it is settled, and the copy with it
 * - Each new one emails the workspace's other owners and admins, and `REPORTS_EMAIL`. The email holds none of
 *   the message. The person who reported gets an email when it is settled
 */
import { paginatedResponse, paginationQuerySchema } from '@rocketflare/kit-contracts/pagination'
import { z } from 'zod'
import { personSchema } from '../channels/index'
import { messageSchema } from '../messages/index'

/** Query-key root, and the entity nudged to those who may read a report. */
export const MESSAGING_REPORTS_ENTITY = 'messaging:reports'

export const reportsConfigShape = {
  /** Who runs this copy of Echo, told of each report. Blank: nobody. */
  REPORTS_EMAIL: z.preprocess(value => (value === '' ? undefined : value), z.email().optional()),
}

export const REPORT_REASONS = [
  'harassment',
  'hate',
  'sexual',
  'violence',
  'illegal',
  'private_information',
  'wrong_or_harmful_answer',
  'other',
] as const
export const reportReasonSchema = z.enum(REPORT_REASONS)
export type ReportReason = z.infer<typeof reportReasonSchema>

/** In the order they are offered. The last but one is offered for an answer of Echo's alone. */
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  harassment: 'Bullying or harassment',
  hate: 'Hate',
  sexual: 'Sexual content',
  violence: 'Threats or violence',
  illegal: 'Something illegal',
  private_information: 'Private information',
  wrong_or_harmful_answer: 'A wrong or harmful answer',
  other: 'Something else',
}
export const reasonsFor = (aboutEcho: boolean): ReportReason[] =>
  REPORT_REASONS.filter(reason => aboutEcho || reason !== 'wrong_or_harmful_answer')

export const REPORT_NOTE_MAX = 1000
export const REPORT_KEPT_DAYS = 90

const why = {
  reason: reportReasonSchema,
  note: z.string().trim().max(REPORT_NOTE_MAX).default(''),
}
export const createReportSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('message'), channelId: z.uuid(), messageId: z.uuid(), ...why }),
  z.object({ kind: z.literal('person'), userId: z.uuid(), ...why }),
])
export type CreateReport = z.input<typeof createReportSchema>

export const reportReceiptSchema = z.object({ id: z.uuid() })
export type ReportReceipt = z.infer<typeof reportReceiptSchema>

export const REPORT_OUTCOMES = ['dismissed', 'dealt_with', 'message_removed'] as const
export const reportOutcomeSchema = z.enum(REPORT_OUTCOMES)

export const reportSchema = z.object({
  id: z.uuid(),
  kind: z.enum(['message', 'echo', 'person']),
  reason: reportReasonSchema,
  note: z.string(),
  at: z.coerce.date(),
  /** `null` once their account is gone. */
  reporter: personSchema.nullable(),
  /** Whom it is about; `null` for Echo, and once their account is gone. */
  about: personSchema.nullable(),
  /** Left out for a person. */
  message: z
    .object({
      /** As it was when it was reported, marks and all. */
      body: z.string(),
      /** The name of the app that wrote it (`../apps`), which is then about nobody. */
      app: z.string().optional(),
      mentions: messageSchema.shape.mentions,
      /** The names of what was attached. */
      files: z.array(z.string()),
      sentAt: z.coerce.date(),
      /** Where it was said, and never which conversation, unless it is a public channel. */
      place: z.enum(['public', 'private', 'dm']),
      channelName: z.string().nullable(),
      /** It is still there to remove. */
      removable: z.boolean(),
    })
    .optional(),
  settled: z
    .object({
      outcome: reportOutcomeSchema,
      at: z.coerce.date(),
      /** `null`: whoever runs this copy of Echo, or an account that is gone. */
      by: personSchema.nullable(),
    })
    .nullable(),
})
export type Report = z.infer<typeof reportSchema>

export const reportsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['open', 'settled']).default('open'),
})
export type ReportsQuery = z.infer<typeof reportsQuerySchema>

export const reportPageSchema = paginatedResponse(reportSchema)
export type ReportPage = z.infer<typeof reportPageSchema>

/** 409 `already_settled` when someone was first. */
export const settleReportSchema = z.object({
  action: z.enum(['dismiss', 'dealt_with', 'remove_message']),
})
export type SettleReport = z.infer<typeof settleReportSchema>

export const adminReportSchema = reportSchema.extend({
  workspace: z.object({ id: z.uuid(), name: z.string() }),
})
export type AdminReport = z.infer<typeof adminReportSchema>
export const adminReportPageSchema = paginatedResponse(adminReportSchema)
export type AdminReportPage = z.infer<typeof adminReportPageSchema>
