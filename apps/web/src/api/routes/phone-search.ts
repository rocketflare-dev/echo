/**
 * `GET /api/global-search`: the phone app's search (`@rocketflare/shared/search/phone`). The same lists
 * as `/api/search`, of messaging's kinds alone, as one list: the best of each kind, then the second of
 * each, as the phone app has always had them.
 */
import { SEARCH_GROUP_MAX, SEARCH_MAX_QUERY } from '@rocketflare/kit-contracts/search'
import { platformOf } from '@rocketflare/kit-core/http/middleware/platform'
import { unitsOf } from '@rocketflare/kit-core/http/middleware/units'
import { withAuthAndDb } from '@rocketflare/kit-core/http/route-helpers'
import { createRouter } from '@rocketflare/kit-core/http/router'
import { validate } from '@rocketflare/kit-core/http/validate'
import { searchEverything } from '@rocketflare/kit-core/search/search'
import { SEARCH_KINDS } from '@rocketflare/shared/search/index'
import { type PhoneSearchResult, phoneSearchQuerySchema } from '@rocketflare/shared/search/phone'

const K = 60

export const phoneSearchRouter = createRouter()

phoneSearchRouter.get('/', validate('query', phoneSearchQuerySchema), async c => {
  const { db, cfg, tenantId, auth, defer, logger } = withAuthAndDb(c)
  const { q, limit } = c.req.valid('query')
  const { groups, unanswered } = await searchEverything(
    { db, cfg, platform: platformOf(c), units: unitsOf(c), tenantId, auth, defer, logger },
    {
      q: q.slice(0, SEARCH_MAX_QUERY).trim(),
      kinds: Object.values(SEARCH_KINDS),
      limit: Math.min(limit, SEARCH_GROUP_MAX),
    }
  )
  // A message found by its words and by its file's name is one row, since both open the same place.
  const found = new Map<string, PhoneSearchResult['items'][number]>()
  for (let place = 0; place < SEARCH_GROUP_MAX; place++) {
    for (const { kind, items } of groups) {
      const item = items[place]
      if (!item || found.has(item.href)) continue
      found.set(item.href, {
        kind,
        title: item.title,
        snippet: item.detail,
        ref: item.id,
        href: item.href,
        provider: kind,
        score: 1 / (K + place + 1),
      })
    }
  }
  return c.json({
    items: [...found.values()].slice(0, limit),
    semantic: 'skipped',
    degraded: unanswered.map(provider => ({ provider, reason: 'error' as const })),
    ranking: { method: 'rrf', k: K, lists: groups.length, rerank: { applied: false } },
  } satisfies PhoneSearchResult)
})
