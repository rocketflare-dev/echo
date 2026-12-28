/** A search result shows no words of a person the searcher blocked (`@rocketflare/shared/blocking/index`). */

import { createTestEnv, setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import type { GlobalSearchResult } from '@rocketflare/plugin-global-search/contracts'
import { BLOCKED_MESSAGE_WORDS } from '@rocketflare/shared/blocking/index'
import { SEARCH_KINDS } from '@rocketflare/shared/search/index'
import { describe, expect, it } from 'vitest'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const t = conversation(db)

describe('search and blocking', () => {
  it('R1: covers the words of a blocked person’s message, for the one who blocked alone', async () => {
    const env = createTestEnv()
    const { tenantId, ann, ben, cat } = await t.workspace()
    const general = await t.channel(tenantId, 'public', [ann, ben, cat])
    const word = `zq${crypto.randomUUID().replaceAll('-', '').replace(/\d/g, 'x')}`
    await t.send(ben, general, `the ${word} plan`)
    const put = await t.call(ann, 'PUT', `/api/messaging/blocks/${ben.id}`, undefined, env)
    expect(put.status).toBe(204)

    const snippets = async (who: Person) => {
      const query = new URLSearchParams({ q: word, kinds: SEARCH_KINDS.message })
      const res = await t.call(who, 'GET', `/api/global-search?${query}`, undefined, env)
      expect(res.status).toBe(200)
      return ((await res.json()) as GlobalSearchResult).items.map(hit => hit.snippet)
    }
    expect(await snippets(ann)).toEqual([BLOCKED_MESSAGE_WORDS])
    expect(await snippets(cat)).toEqual([`the ${word} plan`])
  })
})
