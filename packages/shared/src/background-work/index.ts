/**
 * The jobs that run by themselves, for owners and admins (Agents). Served under `/api/messaging`:
 *
 *   GET  /background-work?page=      → `backgroundWorkSchema`
 *   POST /background-work/read-now   `readNowSchema` → 202: a waiting chat is read without its pause
 *
 * - What ran is what the trace store holds (`ai_spans`, two weeks of it): reading public chats, reading facts,
 *   and preparing documents and conversations for search. Agent runs are not here: they have their own list
 * - Nobody learns what is private: a job on a private channel, a direct message or a document not open to the
 *   whole workspace is listed without its name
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

export const readNowSchema = z.object({ channelId: z.uuid(), rootId: z.uuid().nullable() })
export type ReadNow = z.infer<typeof readNowSchema>

const JOB_LABELS: Record<string, string> = {
  'messaging.read-chat': 'Read a chat',
  'messaging.notice': 'Looked for decisions and open questions',
  'messaging.index-thread': 'Made a conversation searchable',
  'knowledge.extract': 'Looked for facts',
  'knowledge.context': 'Described a document for search',
  'document.index': 'Made a document searchable',
  'document.convert': 'Read a file',
  'document.reembed': 'Rebuilt document search',
  'knowledge.reindex-facts': 'Made facts searchable by meaning',
}
export const jobLabel = (type: string) => JOB_LABELS[type] ?? type
