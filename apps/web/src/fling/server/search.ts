/** Flings in the search box: their own and those shared with them (`searchLists`, the kit's). */
import type { AnyServerDomain } from '@rocketflare/kit-sdk/plugin-types'
import { FLING_SEARCH_KIND, FLING_SUBJECT, flingHref } from '@rocketflare/shared/fling/index'
import { askList } from './service'

type SearchList = NonNullable<AnyServerDomain['searchLists']>[number]

/** Fling is another service: the search box waits this long for it and no longer. */
const WAIT_MS = 1_000

export const flingSearchList: SearchList = {
  kind: FLING_SEARCH_KIND,
  label: 'Flings',
  order: 6,
  guard: { action: 'read', subject: FLING_SUBJECT },
  // Nothing is thrown: a list that fails is shown as unanswered, and most people have no Fling.
  find: async ({ db, cfg, units, auth, tenantId, userId }, { q, limit, signal: asked }) => {
    const signal = AbortSignal.any([asked, AbortSignal.timeout(WAIT_MS)])
    const person = {
      db,
      config: cfg,
      units,
      actor: auth.actor ?? { kind: 'public' as const },
      tenantId,
      userId,
      features: auth.features,
    }
    const late = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
    // A slow answer to a keystroke says nothing of the connection's health.
    const init = { signal, countsForHealth: false }
    try {
      const [mine, shared] = await Promise.race([
        Promise.all([
          askList(person, { list: 'mine', q }, init),
          askList(person, { list: 'shared', q }, init),
        ]),
        late,
      ])
      const found = new Map(
        [...mine.sites, ...shared.sites].map(site => [
          site.name,
          {
            id: site.name,
            title: site.name,
            detail: site.owner ? `From ${site.owner}` : null,
            href: flingHref(site.name),
          },
        ])
      )
      return [...found.values()].slice(0, limit)
    } catch {
      return []
    }
  },
}
