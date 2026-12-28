/**
 * `GET /api/global-search`: search as the phone app asks for it. It is the address and the answer of a
 * plugin Echo no longer has, kept because phones already installed ask it. The web app asks the kit's
 * `/api/search`, which this is one flat list of.
 */
import { z } from 'zod'

export const phoneSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(500),
  /** Taken and not used: no phone sends it. */
  kinds: z.string().max(400).optional(),
  limit: z.coerce.number<number>().int().min(1).max(100).default(20),
})

export const phoneSearchResultSchema = z.object({
  items: z.array(
    z.object({
      kind: z.string(),
      title: z.string(),
      snippet: z.string().nullable(),
      ref: z.string(),
      href: z.string(),
      provider: z.string(),
      score: z.number(),
    })
  ),
  semantic: z.enum(['used', 'unavailable', 'skipped']),
  /** The lists that did not answer. */
  degraded: z.array(
    z.object({ provider: z.string(), reason: z.enum(['timeout', 'error', 'invalid_response']) })
  ),
  ranking: z.object({
    method: z.literal('rrf'),
    k: z.number().int(),
    lists: z.number().int(),
    rerank: z.object({ applied: z.boolean() }),
  }),
})
export type PhoneSearchResult = z.infer<typeof phoneSearchResultSchema>
