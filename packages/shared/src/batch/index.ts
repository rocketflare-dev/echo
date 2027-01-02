/**
 * Several reads in one request (`POST /api/batch`): the browser joins the reads a screen starts at the
 * same moment, and the server answers each as its own route would, in the order they are ready.
 *
 * Only the reads listed here are joined, by both sides. One belongs here when a screen asks for it
 * beside others and it answers JSON from the database. Leave out a file, a stream, and a read that
 * waits for another company's server.
 */
import { z } from 'zod'

export const BATCH_PATH = '/api/batch'
/** The most one request carries. The browser sends a second for what is over. */
export const BATCH_MAX = 20

const ID = '[0-9a-f-]{36}'
const READS = [
  '/api/agents',
  '/api/agents/interrupts',
  '/api/agents/stats',
  '/api/ai/documents',
  '/api/ai/documents/facets',
  '/api/groups',
  '/api/groups/mine',
  '/api/home/summary',
  '/api/integrations',
  '/api/integrations/connections',
  '/api/integrations/mcp/policy',
  '/api/integrations/mcp/servers',
  '/api/invitations/pending',
  '/api/knowledge/review',
  '/api/me',
  '/api/messaging/agreement',
  '/api/messaging/agreement/setting',
  '/api/messaging/blocks',
  '/api/messaging/channels',
  `/api/messaging/channels/${ID}`,
  `/api/messaging/channels/${ID}/apps`,
  `/api/messaging/channels/${ID}/changes`,
  `/api/messaging/channels/${ID}/decisions`,
  `/api/messaging/channels/${ID}/decisions/marks`,
  `/api/messaging/channels/${ID}/members`,
  `/api/messaging/channels/${ID}/messages`,
  '/api/messaging/chat-facts',
  '/api/messaging/emoji',
  '/api/messaging/home',
  '/api/messaging/mentions',
  '/api/messaging/mentions/unread',
  '/api/messaging/notifications/phones',
  '/api/messaging/notifications/settings',
  '/api/messaging/people',
  '/api/messaging/presence',
  '/api/notifications',
  '/api/policies',
  '/api/tenant',
  '/api/tenant/settings',
]
const JOINED = new RegExp(`^(?:${READS.join('|')})(?:\\?[^#\\s\\\\]*)?$`)

/** Whether `path`, with its query, is a read that may be joined with others. */
export const mayJoin = (path: string) => JOINED.test(path)

export const batchRequestSchema = z.object({
  paths: z
    .array(z.string().max(2000).refine(mayJoin, 'Not a read that can be joined'))
    .min(1)
    .max(BATCH_MAX),
})

/** One line of the answer. `i`: which of `paths` it answers. `body`: the route's answer, as it was sent. */
export const batchAnswerSchema = z.object({
  i: z.number().int().nonnegative(),
  status: z.number().int().min(200).max(599),
  body: z.string(),
})
export type BatchAnswer = z.infer<typeof batchAnswerSchema>
