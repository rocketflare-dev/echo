/**
 * The jobs that run by themselves, for owners and admins (Agents). Served under `/api/messaging`:
 *
 *   GET  /background-work?page=      → `backgroundWorkSchema`
 *   GET  /background-work/:id/steps  → `jobStepsSchema`: what one job did, step by step
 *   POST /background-work/read-now   `readNowSchema` → 202: a waiting chat is read for facts without its pause
 *
 * - What ran is what the trace store holds (`ai_spans`, two weeks of it): reading public chats, reading facts,
 *   and preparing documents and conversations for search. Agent runs are not here: they have their own list
 * - Nobody learns what is private: a job on a private channel, a direct message or a document not open to the
 *   whole workspace is listed without its name
 * - A step is what was called, how long it took and its tokens. Never what was read, asked or answered, nor an error's words
 */
import { paginatedResponse } from '@rocketflare/kit-contracts/pagination'
import { z } from 'zod'

export const backgroundWorkSchema = paginatedResponse(
  z.object({
    id: z.string(),
    /** The job's type, such as `knowledge.extract`. */
    type: z.string(),
    failed: z.boolean(),
    startedAt: z.coerce.date(),
    durationMs: z.number().int().nonnegative(),
    /** What it worked on; `null` when that is private or gone. */
    about: z.string().nullable(),
    /** For a reading of facts: how many are kept from it now. */
    facts: z.number().int().nullable(),
    /** How many decisions it suggested. A look at a message is listed only where it suggested one. */
    decisions: z.number().int().nullable(),
    /** It read nothing yet: people were still talking, or the day's budget was spent. It looks again by itself. */
    later: z.boolean(),
  })
).extend({
  /** Public chats with something unread, the next to be read first. */
  waiting: z.array(
    z.object({
      id: z.uuid(),
      channelId: z.uuid(),
      channelName: z.string(),
      /** It is a thread, not what is said outside threads. */
      thread: z.boolean(),
      unread: z.number().int(),
      /** Not before this, and later if somebody speaks again. */
      readAt: z.coerce.date(),
    })
  ),
})
export type BackgroundWork = z.infer<typeof backgroundWorkSchema>

/** The most steps shown of one job. */
export const STEPS_MAX = 200
export const jobStepsSchema = z.object({
  steps: z.array(
    z.object({
      id: z.string(),
      /** How far inside the job: 0 is a step of the job itself. */
      depth: z.number().int().nonnegative(),
      kind: z.string(),
      /** The code's own name for it. */
      name: z.string(),
      model: z.string().nullable(),
      failed: z.boolean(),
      durationMs: z.number().int().nonnegative(),
      inputTokens: z.number().int().nullable(),
      outputTokens: z.number().int().nullable(),
    })
  ),
  /** There are more than are shown. */
  more: z.boolean(),
})
export type JobSteps = z.infer<typeof jobStepsSchema>

export const readNowSchema = z.object({ channelId: z.uuid(), rootId: z.uuid().nullable() })
export type ReadNow = z.infer<typeof readNowSchema>

const JOB_LABELS: Record<string, string> = {
  'messaging.earlier-answer': 'Noticed a decision',
  'messaging.read-chat': 'Read a chat',
  'messaging.notice': 'Looked for promises and open questions',
  'messaging.index-thread': 'Made a conversation searchable',
  'knowledge.extract': 'Looked for facts',
  'knowledge.context': 'Described a document for search',
  'document.index': 'Made a document searchable',
  'document.convert': 'Read a file',
  'document.reembed': 'Rebuilt document search',
  'knowledge.reindex-facts': 'Made facts searchable by meaning',
}
export const jobLabel = (type: string) => JOB_LABELS[type] ?? type
