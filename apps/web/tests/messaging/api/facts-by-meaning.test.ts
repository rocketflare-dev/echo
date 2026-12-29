/**
 * Facts found by what they mean (kit edit, kit-ai's `knowledge/facts/nearest.ts`): what is indexed and when, who is found
 * what, and having them indexed again in Settings → Facts. How well meaning finds them is measured by
 * apps/evals/scripts/chat-signals (`facts`); the embedder here is a fake that knows one synonym.
 */
import { knowledgeSettingsSchema } from '@rocketflare/kit-contracts/ai/knowledge-settings'
import { allTables } from '@rocketflare/kit-sdk/db'
import { setTestFeature } from '@rocketflare/kit-testkit/fixtures/auth'
import {
  seedDocument,
  seedEntity,
  seedFact,
} from '@rocketflare/kit-testkit/fixtures/knowledge-facts'
import {
  createTestEnv,
  json,
  type PlatformChatTurn,
  runQueuedJobs,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { makeJobCtx } from '@rocketflare/kit-testkit/unit'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { kitFacts } from '@/messaging/server/earlier-answers/facts'
import { workspaceReach } from '@/messaging/server/echo/documents'
import { conversation, type Person } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const { workspace, channel, send, call } = conversation(db)
const { answer } = echoRuns(db)
const { knowledgeFactVectors, knowledgeEntities, knowledgeFacts } = allTables(db)
const PARTNER = 'ask-echo.partner'
const REINDEX = 'knowledge.reindex-facts'

async function world() {
  const w = await workspace()
  const { tenantId } = w
  const env = createTestEnv()
  await setTestFeature(db, 'knowledge-facts', tenantId, true, w.owner.id)
  /** What was embedded, in order. */
  const embedded: string[] = []
  const { ai } = stubs(env)
  if (!ai) throw new Error('this env has no AI binding')
  const others = ai.respond
  ai.respond = async (model, inputs) => {
    if (!Array.isArray(inputs.text)) return others(model, inputs)
    const texts = inputs.text as string[]
    embedded.push(...texts)
    // "Runs" means "chief executive", and everything else is about something else.
    const axis = (text: string) => (/runs|chief executive/.test(text) ? 0 : 1)
    const data = texts.map(text =>
      Array.from({ length: 1024 }, (_, i) => (i === axis(text) ? 1 : 0))
    )
    return { shape: [texts.length, 1024], data }
  }
  const document = await seedDocument(db, { tenantId, title: 'Partners' })
  const tessel = await seedEntity(db, { tenantId, name: 'Tessel', type: PARTNER })
  const fact = (key: string, value: string, more: Partial<Parameters<typeof seedFact>[1]> = {}) =>
    seedFact(db, {
      tenantId,
      entityId: tessel.id,
      entityType: PARTNER,
      documentId: document.id,
      key,
      value,
      quote: `${value} it is`,
      ...more,
    })
  const ceo = await fact('chief_executive', 'Nora Field')
  const hq = await fact('headquarters', 'Leeds')
  const ctx = makeJobCtx({ db, env })
  const find = async (query: string, scope = workspaceReach(tenantId)) =>
    (
      await (
        await kitFacts()
      ).findFacts(db, ctx.config, ctx.platform, scope, query, {
        limit: 5,
        minScore: 0.5,
      })
    ).map(one => one.id)
  const settings = async (who: Person) =>
    knowledgeSettingsSchema.parse(
      await json(await call(who, 'GET', '/api/ai/knowledge', undefined, env))
    ).facts.index
  const reindex = (who: Person, body = {}) =>
    call(who, 'POST', '/api/ai/knowledge/facts/reindex', body, env)
  return { ...w, env, embedded, document, tessel, fact, ceo, hq, find, settings, reindex }
}

describe('finding a fact by meaning', () => {
  it('finds one whose words are not in the question, and embeds each fact once', async () => {
    const w = await world()
    expect(await w.find('who runs it?')).toEqual([w.ceo.id])
    expect(w.embedded).toContain('Tessel (partner), chief executive: Nora Field. Nora Field it is')
    expect(w.embedded).toHaveLength(3)
    await w.find('who runs it?')
    expect(w.embedded).toHaveLength(4)
  })

  it('embeds a fact again when what it is about is renamed', async () => {
    const w = await world()
    await w.find('who runs it?')
    await db
      .update(knowledgeEntities)
      .set({ name: 'Tessel Group' })
      .where(eq(knowledgeEntities.id, w.tessel.id))
    expect(await w.find('who runs it?')).toEqual([w.ceo.id])
    expect(w.embedded.filter(text => text.startsWith('Tessel Group (partner)'))).toHaveLength(2)
  })

  it('never one of another workspace, one whose document is not open, or one that was rejected', async () => {
    const [w, other] = [await world(), await world()]
    const closed = await seedDocument(db, {
      tenantId: w.tenantId,
      title: 'Bens',
      groupIds: [],
      ownerUserId: w.ben.id,
    })
    await w.fact('chief_executive', 'Secret Name', { documentId: closed.id })
    await w.fact('chief_executive', 'Wrong Name', { state: 'rejected' })
    await other.find('who runs it?')
    expect(await w.find('who runs it?')).toEqual([w.ceo.id])
    // Nor by an index that already holds the rejected one.
    await db
      .update(knowledgeFacts)
      .set({ state: 'rejected' })
      .where(eq(knowledgeFacts.id, w.ceo.id))
    expect(await w.find('who runs it?')).toEqual([])
  })

  it('Echo is given it for a question that names nothing', async () => {
    const w = await world()
    const general = await channel(w.tenantId, 'public', [w.ann], w.ann)
    await send(w.ann, general, '<@echo> who runs it?', undefined, w.env)
    const search: PlatformChatTurn = {
      toolCalls: [{ name: 'search_knowledge', input: { query: 'who runs it?' } }],
    }
    const calls = await answer(w.env, w.tenantId, [search, submit({ sourceIds: [] })])
    const said = JSON.stringify(calls.at(-1))
    expect(said).toContain('Nora Field')
    expect(said).not.toContain('Leeds')
  })

  it('the search box finds it from three words on, and not for fewer', async () => {
    const w = await world()
    const facts = async (q: string) => {
      const found = await json<{ groups: { kind: string; items: { id: string }[] }[] }>(
        await call(w.ann, 'GET', `/api/search?q=${encodeURIComponent(q)}`, undefined, w.env)
      )
      return found.groups.find(group => group.kind === 'fact')?.items.map(one => one.id) ?? []
    }
    expect(await facts('who runs it')).toEqual([w.ceo.id])
    w.embedded.length = 0
    expect(await facts('runs it')).toEqual([])
    // Messages are looked for by meaning too: that one is theirs.
    expect(w.embedded).toEqual(['runs it'])
  })
})

describe('indexing facts again', () => {
  it('an admin sees how many are not indexed, and has them indexed', async () => {
    const w = await world()
    expect(await w.settings(w.admin)).toMatchObject({ total: 2, stale: 2 })
    expect((await w.reindex(w.admin)).status).toBe(202)
    const [job] = await runQueuedJobs(w.env, db, REINDEX)
    expect(job?.outcome).toBe('ack')
    expect(await w.settings(w.admin)).toMatchObject({ total: 2, stale: 0 })
    // With none left there is nothing to queue.
    stubs(w.env).queue.clear()
    await w.reindex(w.admin)
    expect(stubs(w.env).queue.messages).toEqual([])
  })

  it('"again" does all of them, which are found by meaning meanwhile', async () => {
    const w = await world()
    await w.find('who runs it?')
    const mine = await db
      .select({ id: knowledgeFactVectors.factId })
      .from(knowledgeFactVectors)
      .where(eq(knowledgeFactVectors.tenantId, w.tenantId))
    expect(mine).toHaveLength(2)
    w.embedded.length = 0
    expect((await w.reindex(w.admin, { again: true })).status).toBe(202)
    expect(await w.settings(w.admin)).toMatchObject({ total: 2, stale: 2 })
    await runQueuedJobs(w.env, db, REINDEX)
    expect(w.embedded).toHaveLength(2)
    expect(await w.settings(w.admin)).toMatchObject({ stale: 0 })
  })

  it('for admins only, and only where facts are on', async () => {
    const w = await world()
    expect((await w.reindex(w.ann)).status).toBe(403)
    await setTestFeature(db, 'knowledge-facts', w.tenantId, false, w.owner.id)
    expect((await w.reindex(w.admin)).status).toBe(404)
  })
})
