/**
 * Echo reading the Knowledge base (`src/messaging/server/echo/documents.ts`): whose documents and facts it is
 * given in Ask Echo and where others read, what its answer cites, and to whom. And what facts are read from.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import { ingestDocument } from '@rocketflare/kit-sdk/knowledge'
import { groupMembers, groups, groupTypes } from '@rocketflare/kit-sdk/schema-symbols'
import { setTestFeature } from '@rocketflare/kit-testkit/fixtures/auth'
import { testHost } from '@rocketflare/kit-testkit/fixtures/entry-points'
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
import { channelSchema } from '@rocketflare/shared/channels/index'
import { INDEX_THREAD_JOB } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { ECHO_SAYS } from '@/messaging/server/echo/reply'
import { conversation, type Person } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const factTypes = testHost.units.flatMap(
  unit =>
    ('knowledgeEntityTypes' in unit ? unit.knowledgeEntityTypes : []) as {
      type: string
      facts: { shape: object }
      askedOnly?: boolean
    }[]
)
const { workspace, channel, call, send, thread } = conversation(db)
const { answer, startJobs, finishRuns } = echoRuns(db)

const use = (name: string, input: unknown): PlatformChatTurn => ({ toolCalls: [{ name, input }] })
const CUSTOMER = 'ask-echo.customer'

/** Ann is in Sales. One document is open to all, one to Sales, one is Ben's alone. */
async function world() {
  const w = await workspace()
  const { tenantId, ann, ben } = w
  const env = createTestEnv()
  const [type] = await db.insert(groupTypes).values({ tenantId, name: 'Team' }).returning()
  const [sales] = await db
    .insert(groups)
    .values({ tenantId, name: 'Sales', groupTypeId: type?.id ?? '' })
    .returning()
  const groupId = sales?.id ?? ''
  await db.insert(groupMembers).values({ tenantId, groupId, userId: ann.id })
  const { chunks } = allTables(db)
  const document = async (
    title: string,
    more: { groupIds?: string[]; ownerUserId?: string } = {}
  ) => {
    const doc = await seedDocument(db, { tenantId, title, ...more })
    await db.insert(chunks).values({
      tenantId,
      documentId: doc.id,
      seq: 0,
      text: title,
      embedding: Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0)),
    })
    return doc
  }
  const open = await document('OPENDOC renewal terms')
  const shared = await document('SALESDOC renewal terms', { groupIds: [groupId] })
  const private_ = await document('BENSDOC renewal terms', { groupIds: [], ownerUserId: ben.id })
  const general = await channel(tenantId, 'public', [ann, ben, w.owner, w.admin], ann)
  const own = async (who: Person) =>
    channelSchema.parse(
      await json(await call(who, 'POST', '/api/messaging/direct-messages/echo', undefined, env))
    ).id
  const ask = async (who: Person, channelId: string, script: PlatformChatTurn[]) => {
    const text = channelId === general ? '<@echo> renewal terms?' : 'renewal terms?'
    const question = await send(who, channelId, text, undefined, env)
    const calls = await answer(env, tenantId, script)
    const replyFor = async (reader: Person) =>
      (await thread(reader, channelId, question.id)).items.find(m => m.echo)
    return { calls, said: JSON.stringify(calls.at(-1)), replyFor }
  }
  return { ...w, env, groupId, open, shared, private_, general, own, ask }
}

const everyTool = (id: string) => [
  use('search_knowledge', { query: 'renewal terms' }),
  use('list_documents', {}),
  use('get_document', { documentId: id }),
]

describe('whose documents', () => {
  it('R1: answers from a document, and links it for everyone who may open it', async () => {
    const w = await world()
    const { said, replyFor } = await w.ask(w.ann, w.general, [
      use('search_knowledge', { query: 'renewal terms' }),
      submit({ sourceIds: [w.open.id] }),
    ])
    expect(said).toContain('OPENDOC')
    for (const reader of [w.ann, w.ben]) {
      const reply = await replyFor(reader)
      expect(reply?.body).toBe('It flies on Friday.')
      expect(reply?.echo?.privateTo).toBeUndefined()
      expect(reply?.echo?.documents).toEqual([{ id: w.open.id, title: w.open.title }])
    }
  })

  it.each(['ann', 'owner', 'admin'] as const)(
    'R2: asked in a channel, %s is answered only from what the whole workspace may open',
    async who => {
      const w = await world()
      for (const hidden of [w.shared, w.private_]) {
        const { said, replyFor } = await w.ask(w[who], w.general, [
          ...everyTool(hidden.id),
          submit({ sourceIds: [hidden.id, w.open.id] }),
        ])
        expect(said).toContain('OPENDOC')
        expect(said).toContain('document_not_found')
        expect(said).not.toMatch(/SALESDOC|BENSDOC/)
        expect((await replyFor(w[who]))?.echo?.documents).toEqual([
          { id: w.open.id, title: w.open.title },
        ])
      }
    }
  )

  it('R2: in Ask Echo it reads what the asker may open, and nothing else', async () => {
    const w = await world()
    const asked = await w.ask(w.ann, await w.own(w.ann), [
      ...everyTool(w.private_.id),
      submit({ sourceIds: [w.shared.id, w.private_.id] }),
    ])
    expect(asked.said).toContain('SALESDOC')
    expect(asked.said).not.toContain('BENSDOC')
    expect((await asked.replyFor(w.ann))?.echo?.documents).toEqual([
      { id: w.shared.id, title: w.shared.title },
    ])
    const bens = await w.ask(w.ben, await w.own(w.ben), [...everyTool(w.shared.id), submit()])
    expect(bens.said).toContain('BENSDOC')
    expect(bens.said).not.toContain('SALESDOC')
  })

  it('R2: someone who left the group no longer has the link, nor gets an answer drawn from it', async () => {
    const w = await world()
    const conversationId = await w.own(w.ann)
    const { replyFor } = await w.ask(w.ann, conversationId, [
      use('search_knowledge', { query: 'renewal terms' }),
      submit({ sourceIds: [w.shared.id] }),
    ])
    expect((await replyFor(w.ann))?.echo?.documents).toHaveLength(1)
    const leave = () =>
      db
        .delete(groupMembers)
        .where(and(eq(groupMembers.tenantId, w.tenantId), eq(groupMembers.userId, w.ann.id)))
    // Once the model has read it, and before it answers.
    const question = await send(w.ann, conversationId, 'renewal terms again?', undefined, w.env)
    await startJobs(w.env)
    const { ai } = stubs(w.env)
    if (!ai) throw new Error('this env has no AI binding')
    const script = [
      use('search_knowledge', { query: 'renewal terms' }),
      submit({ sourceIds: [w.shared.id] }),
    ]
    await finishRuns(w.env, w.tenantId, script, undefined, async () => {
      const respond = ai.respond.bind(ai)
      ai.respond = async (model, inputs) => {
        if (JSON.stringify(inputs.messages ?? '').includes('SALESDOC')) await leave()
        return respond(model, inputs)
      }
    })
    const late = (await thread(w.ann, conversationId, question.id)).items.find(m => m.echo)
    expect(late?.body).toBe(ECHO_SAYS.unreadable)
    expect((await replyFor(w.ann))?.echo?.documents).toBeUndefined()
  })

  it('threads are never among the documents, and with none Echo has no tools for them', async () => {
    const w = await workspace()
    const env = createTestEnv()
    const channelId = await channel(w.tenantId, 'public', [w.ann])
    await send(w.ann, channelId, 'THREADWORD renewal terms', undefined, env)
    await runQueuedJobs(env, db, INDEX_THREAD_JOB)
    await send(w.ann, channelId, '<@echo> renewal terms?', undefined, env)
    const [call_] = await answer(env, w.tenantId)
    expect(JSON.stringify(call_?.tools)).not.toMatch(/search_knowledge|get_document|lookup_facts/)
    await seedDocument(db, { tenantId: w.tenantId, title: 'A document' })
    await send(w.ann, channelId, '<@echo> renewal terms again?', undefined, env)
    const calls = await answer(env, w.tenantId, [use('list_documents', {}), submit()])
    const listed = JSON.stringify(calls.at(-1)?.messages.at(-1))
    expect(listed).toContain('A document')
    expect(listed).not.toMatch(/THREADWORD|#/)
  })
})

describe('facts', () => {
  it('R3: are kept about customers, partners, projects, people and competitors', () => {
    const [read, asked] = [false, true].map(only =>
      factTypes.filter(one => Boolean(one.askedOnly) === only).map(one => one.type)
    )
    expect(asked).toEqual(['ask-echo.other'])
    expect(read).toEqual(
      ['customer', 'partner', 'project', 'person', 'competitor'].map(name => `ask-echo.${name}`)
    )
  })

  it('R3: cover what people write about a company: where it is, who runs it, how it ranks', () => {
    const keys = Object.fromEntries(factTypes.map(one => [one.type, Object.keys(one.facts.shape)]))
    for (const name of ['customer', 'partner', 'competitor'])
      expect(keys[`ask-echo.${name}`]).toEqual(
        expect.arrayContaining(['headquarters', 'chief_executive'])
      )
    expect(keys['ask-echo.competitor']).toContain('standing')
  })

  it('R3: are looked up in the same reach as documents, and only while the flag is on', async () => {
    const w = await world()
    const entity = await seedEntity(db, {
      tenantId: w.tenantId,
      name: 'Brightside',
      type: CUSTOMER,
    })
    const fact = (documentId: string, value: string, key: string) =>
      seedFact(db, {
        tenantId: w.tenantId,
        entityId: entity.id,
        entityType: CUSTOMER,
        documentId,
        key,
        value,
        quote: value,
      })
    await fact(w.open.id, 'OPENFACT', 'industry')
    await fact(w.shared.id, 'SALESFACT', 'contract_value')
    const script = [
      use('lookup_facts', { entity: 'Brightside' }),
      submit({ sourceIds: [w.open.id] }),
    ]
    const off = await w.ask(w.ann, w.general, [submit()])
    expect(JSON.stringify(off.calls[0]?.tools)).not.toContain('lookup_facts')
    await setTestFeature(db, 'knowledge-facts', w.tenantId, true, w.owner.id)
    const shared = await w.ask(w.ann, w.general, script)
    expect(shared.said).toContain('OPENFACT')
    expect(shared.said).not.toMatch(/SALESFACT|SALESDOC/)
    expect((await shared.replyFor(w.ben))?.echo?.documents).toHaveLength(1)
    const own = await w.ask(w.ann, await w.own(w.ann), script)
    expect(own.said).toContain('SALESFACT')
  })

  it('R3: are read from a document, and never from an indexed thread', async () => {
    const w = await workspace()
    const env = createTestEnv()
    await setTestFeature(db, 'knowledge-facts', w.tenantId, true, w.owner.id)
    const queued = () =>
      stubs(env).queue.messages.filter(
        ({ body }) => (body as { type: string }).type === 'knowledge.extract'
      )
    const channelId = await channel(w.tenantId, 'public', [w.ann])
    await send(w.ann, channelId, 'Brightside renews in May', undefined, env)
    await runQueuedJobs(env, db, INDEX_THREAD_JOB)
    await runQueuedJobs(env, db, 'knowledge.extract')
    const { knowledgeFacts } = allTables(db)
    expect(
      await db.select().from(knowledgeFacts).where(eq(knowledgeFacts.tenantId, w.tenantId))
    ).toEqual([])
    expect(queued()).toHaveLength(0)
    await ingestDocument(makeJobCtx({ db, env }), {
      tenantId: w.tenantId,
      userId: w.ann.id,
      source: 'messaging:test',
      title: 'Brightside',
      text: 'Brightside renews in May',
    })
    expect(queued()).toHaveLength(1)
  })
})
