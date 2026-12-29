/**
 * Private conversations in the kit's knowledge index, asked as every role through every way in: the
 * Documents page's API, search, ⌘K, the assistant's tools over MCP, agent runs and the Groups API.
 *
 * It pins the app's edits to kit files (CLAUDE.md lists them): `messaging` documents and runs know
 * no admin, and Echo's groups are nobody's to see or change. The documents are inserted here, as the
 * indexer writes them, so this holds whatever the indexer does.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import { documents, groupMembers, groups, groupTypes } from '@rocketflare/kit-sdk/schema-symbols'
import { FakeChatClient, scriptChatClient } from '@rocketflare/kit-testkit/fixtures/ai'
import { setTestFeature } from '@rocketflare/kit-testkit/fixtures/auth'
import { testHost } from '@rocketflare/kit-testkit/fixtures/entry-points'
import {
  seedDocument,
  seedEntity,
  seedFact,
  useKnowledgeEntityTypes,
} from '@rocketflare/kit-testkit/fixtures/knowledge-facts'
import {
  aguiFrames,
  bearerHeader,
  callMcpTool,
  createTestApiKey,
  createTestEnv,
  createTestSession,
  createTestTenant,
  json,
  linkUserToTenant,
  request,
  runQueuedJobs,
  scriptPlatformChat,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { ECHO_AGENT } from '@rocketflare/shared/at-echo/index'
import { channelSchema } from '@rocketflare/shared/channels/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { threadSource } from '@rocketflare/shared/search/index'
import { and, eq, isNotNull } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { messagingChannels } from '@/messaging/db/schema'
import { ACCESS_GROUP_TYPE, ensureAccessGroup } from '@/messaging/server/access-group'
import { conversation, ids, type Person } from './conversation'

const db = setupTestDatabase()
const { person, workspace, channel, call } = conversation(db)
const DOCS = '/api/ai/documents'
/** In every indexed text, and in nothing else. */
const WORD = 'zeppelin'

const get = (who: Person, path: string) => call(who, 'GET', path)
async function body<T>(res: Promise<Response>): Promise<T> {
  const answer = await res
  expect(answer.status).toBeLessThan(300)
  return (await json(answer)) as T
}

async function started(who: Person, path: string, input: unknown) {
  return channelSchema.parse(await body(call(who, 'POST', `/api/messaging${path}`, input))).id
}
const privateChannel = (who: Person, ...others: Person[]) =>
  started(who, '/channels', {
    kind: 'private',
    name: `p-${crypto.randomUUID()}`,
    userIds: ids(...others),
  })
const directMessage = (who: Person, ...others: Person[]) =>
  started(who, '/direct-messages', { userIds: ids(...others) })

/** A thread in the index, as the indexer writes it. */
async function thread(tenantId: string, channelId: string, kind: 'public' | 'private' | 'dm') {
  const text = `${WORD} said in a ${kind} conversation`
  const [doc] = await db
    .insert(documents)
    .values({
      tenantId,
      title: text,
      domain: MESSAGING_ID,
      source: threadSource(channelId),
      externalId: crypto.randomUUID(),
      content: text,
      sizeBytes: text.length,
      chunkCount: 1,
      status: 'indexed',
      visibility: kind === 'public' ? 'tenant' : 'groups',
    })
    .returning()
  if (!doc) throw new Error('no document')
  const { chunks, documentGroups } = allTables(db)
  await db.insert(chunks).values({
    tenantId,
    documentId: doc.id,
    seq: 0,
    text,
    embedding: Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0)),
  })
  if (kind !== 'public') {
    const groupId = await db.transaction(tx => ensureAccessGroup(tx, tenantId, channelId))
    await db.insert(documentGroups).values({ tenantId, documentId: doc.id, groupId })
  }
  return doc.id
}

/** The Documents and Search pages show no conversation to anyone, in a list, a source or a count. */
async function libraryIsEmpty(who: Person) {
  const env = createTestEnv()
  type Listed = { items: unknown[]; pagination: { total: number }; progress: unknown }
  for (const query of ['?pageSize=100', '?status=indexed', `?q=${WORD}`, '?owner=none']) {
    const listed = await body<Listed>(get(who, `${DOCS}${query}`))
    expect([listed.items, listed.pagination.total]).toEqual([[], 0])
    expect(listed.progress).toEqual({ indexing: 0, reading: 0 })
  }
  for (const filters of [undefined, { sourcePrefixes: [`${MESSAGING_ID}:`] }]) {
    const search = await call(who, 'POST', `${DOCS}/search`, { query: WORD, limit: 20, filters })
    if (search.status === 200) expect(await json(search)).toMatchObject({ hits: [], documents: [] })
    else expect([search.status, filters === undefined]).toEqual([400, false])
  }
  expect(await body(get(who, `${DOCS}/facets`))).toMatchObject({
    total: 0,
    sources: [],
    contentTypes: [],
    oldest: null,
    staleEmbeddings: 0,
    list: { owners: [], unowned: 0, contentTypes: [] },
  })
  const found = await body<{ groups: { kind: string }[] }>(get(who, `/api/search?q=${WORD}`))
  expect(found.groups.map(group => group.kind)).not.toContain('document')
  // Upkeep, for admins only: the threads here have no embedding model, so all of them are stale.
  const none = { staleEmbeddings: 0, staleChunks: 0 }
  const [health, reembed] = [
    await get(who, `${DOCS}/health`),
    await call(who, 'POST', `${DOCS}/reembed`, undefined, env),
  ]
  expect(reembed.status === 403).toBe(health.status === 403)
  if (health.status !== 403) {
    expect(await json(health)).toMatchObject({ documents: { total: 0, indexed: 0 }, ...none })
    expect(await json(reembed)).toMatchObject(none)
  }
  const home = await get(who, '/api/home')
  if (home.status === 200) expect(await home.text()).not.toContain('conversation')
}

/** Which of `docs` this person can open by its id, having looked for them everywhere else. */
async function finds(who: Person, docs: string[]): Promise<string[]> {
  await libraryIsEmpty(who)
  const seen: string[] = []
  for (const id of docs) {
    const statuses = new Set<number>()
    for (const part of ['', '/content', '/passages', '/card'])
      statuses.add((await get(who, `${DOCS}/${id}${part}`)).status)
    expect([...statuses]).toHaveLength(1)
    if (statuses.has(200)) seen.push(id)
    else expect(statuses).toEqual(new Set([404]))
    // Facts are off; were they on, they are read through the same rule.
    expect((await get(who, `/api/knowledge/documents/${id}/facts`)).status).toBe(404)
  }
  const palette = `${await (await get(who, `/api/search?q=${WORD}`)).text()}
    ${await (await get(who, `/api/global-search?q=${WORD}`)).text()}`
  for (const id of docs) if (!seen.includes(id)) expect(palette).not.toContain(id)
  if (!seen.length) expect(palette).not.toContain('conversation')
  return seen.sort()
}

/**
 * Echo has the kit's Chat off (`src/chat-switch.ts`): what it can reach is asked of the app as it
 * is with it on, which is how Ask Echo will bring it back.
 */
async function appWithChat() {
  const { createApp } = await import('@/api/index')
  // By its id, which is what mounts chat and lists its prompts: a test may not import the unit.
  return createApp([...testHost.units, { id: 'kit:chat', kind: 'kit' }])
}

/** The assistant's own tools, called by a scripted model in this person's chat. */
async function chatFinds(who: Person, docs: string[]): Promise<string[]> {
  const env = createTestEnv()
  scriptPlatformChat(env, [
    {
      toolCalls: [
        { id: 'search', name: 'search_knowledge', input: { query: WORD } },
        ...docs.map(id => ({ id, name: 'get_document', input: { documentId: id } })),
      ],
    },
    { text: 'done' },
  ])
  const app = await appWithChat()
  const ask = (path: string, input?: unknown) =>
    request(path, { method: 'POST', headers: who.headers }, { env, app, json: input })
  const chat = await body<{ id: string }>(ask('/api/chat/conversations'))
  const frames = await aguiFrames(
    await ask(`/api/chat/conversations/${chat.id}/messages`, { content: 'hi' })
  )
  const results = new Map(
    frames.flatMap(f =>
      f.type === 'TOOL_CALL_RESULT' ? [[f.toolCallId, String(f.content)] as const] : []
    )
  )
  expect(results.size).toBe(docs.length + 1)
  const seen = docs.filter(id => !results.get(id)?.includes('document_not_found'))
  expect(docs.filter(id => results.get('search')?.includes(id))).toEqual(seen)
  return seen.sort()
}

/** The same question put by the assistant's tools, as that person's connected client. */
async function toolsFind(who: Person, tenantId: string, docs: string[]): Promise<string[]> {
  const ask = (tool: string, args: Record<string, unknown>) =>
    callMcpTool(db, tool, { as: who.id, tenant: tenantId, args })
  const [search, list] = [
    await ask('search_knowledge', { query: WORD }),
    await ask('list_documents', {}),
  ]
  expect(search.listed && list.listed).toBe(true)
  const seen = docs.filter(id => list.text?.includes(id))
  expect(docs.filter(id => search.text?.includes(id))).toEqual(seen)
  for (const id of docs) {
    const read = await ask('get_document', { documentId: id })
    const answer = read.json as { error?: string }
    expect(answer.error).toBe(seen.includes(id) ? undefined : 'document_not_found')
  }
  return seen.sort()
}

/** A workspace with a thread in each kind of conversation, all of Ann's and Cat's. */
async function indexed() {
  const w = await workspace()
  const secret = await privateChannel(w.ann, w.cat)
  const dm = await directMessage(w.ann, w.cat)
  const open = await channel(w.tenantId, 'public', [w.ann], w.ann)
  const docs = {
    secret: await thread(w.tenantId, secret, 'private'),
    dm: await thread(w.tenantId, dm, 'dm'),
    open: await thread(w.tenantId, open, 'public'),
  }
  return { ...w, secret, dm, open, docs, all: Object.values(docs) }
}

const groupOf = async (channelId: string) => {
  const [row] = await db
    .select({ id: messagingChannels.accessGroupId })
    .from(messagingChannels)
    .where(eq(messagingChannels.id, channelId))
  return row?.id ?? null
}
const inGroup = async (groupId: string | null) =>
  (
    await db
      .select({ id: groupMembers.userId })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, groupId ?? ''))
  )
    .map(row => row.id)
    .sort()

describe('who finds a conversation', () => {
  let w: Awaited<ReturnType<typeof indexed>>
  beforeAll(async () => {
    w = await indexed()
  })

  it('finds everything for the people in it', async () => {
    expect(await finds(w.ann, w.all)).toEqual([...w.all].sort())
    expect(await toolsFind(w.ann, w.tenantId, w.all)).toEqual([...w.all].sort())
    expect(await chatFinds(w.ann, w.all)).toEqual([...w.all].sort())
  })

  it('R3: a member outside a private channel or direct message finds only what is public', async () => {
    expect(await finds(w.ben, w.all)).toEqual([w.docs.open])
    expect(await toolsFind(w.ben, w.tenantId, w.all)).toEqual([w.docs.open])
    expect(await chatFinds(w.ben, w.all)).toEqual([w.docs.open])
  })

  it('R5: an owner and an admin find only what is public', async () => {
    for (const who of [w.owner, w.admin]) {
      expect(await finds(who, w.all)).toEqual([w.docs.open])
      expect(await toolsFind(who, w.tenantId, w.all)).toEqual([w.docs.open])
      expect(await chatFinds(who, w.all)).toEqual([w.docs.open])
    }
  })

  it('R5: a platform admin who is a member finds only what is public', async () => {
    const who = await person(w.tenantId, 'member', true)
    expect(await finds(who, w.all)).toEqual([w.docs.open])
  })

  it('R3: a guest is refused by every way into the index, their own conversations’ too', async () => {
    const x = await indexed()
    const guest = await person(x.tenantId, GUEST_ROLE as 'member')
    const joined = await call(x.ann, 'POST', `/api/messaging/channels/${x.secret}/members`, {
      userIds: [guest.id],
    })
    expect(joined.status).toBeLessThan(300)
    const paths = [
      DOCS,
      `/api/search?q=${WORD}`,
      `/api/global-search?q=${WORD}`,
      '/api/groups/mine',
      ...x.all.map(id => `${DOCS}/${id}`),
    ]
    for (const path of paths) expect((await get(guest, path)).status, path).toBe(403)
    await expect(toolsFind(guest, x.tenantId, x.all)).rejects.toThrow()
  })

  it('R5: a visiting platform admin finds nothing, public channels included', async () => {
    const visitor = await person(w.tenantId, 'support', true)
    expect(await finds(visitor, w.all)).toEqual([])
    expect(await chatFinds(visitor, w.all)).toEqual([])
    await expect(toolsFind(visitor, w.tenantId, w.all)).rejects.toThrow('mcp_not_allowed')
  })

  it('R5: an API key finds what its maker does, and no more', async () => {
    const { key } = await createTestApiKey(db, w.tenantId, w.admin.id)
    expect(await finds({ ...w.admin, headers: bearerHeader(key) }, w.all)).toEqual([w.docs.open])
  })

  it('finds nothing for another workspace, even for someone in both', async () => {
    const elsewhere = (await createTestTenant(db)).id
    await linkUserToTenant(db, w.ann.id, elsewhere, 'owner')
    const headers = sessionCookieHeader(await createTestSession(db, w.ann.id, elsewhere))
    expect(await finds({ ...w.ann, headers }, w.all)).toEqual([])
  })

  it('R5: owning the document opens nothing', async () => {
    const x = await indexed()
    await db.update(documents).set({ ownerUserId: x.ben.id }).where(eq(documents.id, x.docs.dm))
    expect(await finds(x.ben, x.all)).toEqual([x.docs.open])
  })
})

describe('leaving', () => {
  it('R4: someone removed from a private channel finds nothing from it at once', async () => {
    const w = await indexed()
    expect(await finds(w.cat, w.all)).toEqual([...w.all].sort())
    const gone = await call(
      w.ann,
      'DELETE',
      `/api/messaging/channels/${w.secret}/members/${w.cat.id}`
    )
    expect(gone.status).toBeLessThan(300)
    expect(await finds(w.cat, w.all)).toEqual([w.docs.dm, w.docs.open].sort())
    expect(await toolsFind(w.cat, w.tenantId, w.all)).toEqual([w.docs.dm, w.docs.open].sort())
    expect(await finds(w.ann, w.all)).toEqual([...w.all].sort())
  })

  it('R4: someone who left it, or the workspace, finds nothing from it', async () => {
    const w = await indexed()
    const left = await call(w.cat, 'POST', `/api/messaging/channels/${w.secret}/leave`)
    expect(left.status).toBeLessThan(300)
    expect(await finds(w.cat, w.all)).toEqual([w.docs.dm, w.docs.open].sort())
    const removed = await call(w.owner, 'DELETE', `/api/members/${w.cat.id}`)
    expect(removed.status).toBeLessThan(300)
    expect(await inGroup(await groupOf(w.dm))).toEqual([w.ann.id])
  })
})

describe('the group behind a conversation', () => {
  it('follows the member list through every change', async () => {
    const w = await workspace()
    const id = await privateChannel(w.ann, w.ben)
    const groupId = await groupOf(id)
    expect(await inGroup(groupId)).toEqual(ids(w.ann, w.ben))
    await body(
      call(w.ann, 'POST', `/api/messaging/channels/${id}/members`, { userIds: [w.cat.id] })
    )
    expect(await inGroup(groupId)).toEqual(ids(w.ann, w.ben, w.cat))
    await call(w.ben, 'POST', `/api/messaging/channels/${id}/leave`)
    expect(await inGroup(groupId)).toEqual(ids(w.ann, w.cat))
    expect(await groupOf(id)).toBe(groupId)
    const dm = await directMessage(w.ann, w.ben)
    expect(await inGroup(await groupOf(dm))).toEqual(ids(w.ann, w.ben))
  })

  it('is made once, from the member list, for a channel older than search', async () => {
    const w = await workspace()
    const id = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    expect(await groupOf(id)).toBeNull()
    const made = await Promise.all(
      Array.from({ length: 5 }, () => db.transaction(tx => ensureAccessGroup(tx, w.tenantId, id)))
    )
    expect(new Set(made).size).toBe(1)
    expect(await inGroup(made[0] ?? null)).toEqual(ids(w.ann, w.ben))
    const all = await db.select().from(groups).where(eq(groups.tenantId, w.tenantId))
    expect(all).toHaveLength(1)
    // Its name says nothing.
    expect(all[0]?.name).toMatch(/^[0-9a-f-]{36}$/)
    expect(all[0]?.name).not.toBe(id)
  })

  it('is not made for a public channel, or from another workspace', async () => {
    const w = await workspace()
    const open = await channel(w.tenantId, 'public', [w.ann], w.ann)
    const secret = await channel(w.tenantId, 'private', [w.ann], w.ann)
    const other = (await createTestTenant(db)).id
    await expect(db.transaction(tx => ensureAccessGroup(tx, w.tenantId, open))).rejects.toThrow(
      'public'
    )
    await expect(db.transaction(tx => ensureAccessGroup(tx, other, secret))).rejects.toThrow(
      'no such channel'
    )
  })
})

describe("the kit's screens", () => {
  it('let nobody change who sees a conversation, or delete it', async () => {
    const w = await indexed()
    // The admin is in it, so it is theirs to read and still not to publish.
    await body(
      call(w.ann, 'POST', `/api/messaging/channels/${w.secret}/members`, {
        userIds: [w.admin.id],
      })
    )
    await db.update(documents).set({ ownerUserId: w.ann.id }).where(eq(documents.id, w.docs.secret))
    for (const who of [w.admin, w.ann])
      for (const id of [w.docs.secret, w.docs.open]) {
        const path = `${DOCS}/${id}`
        expect(
          (await call(who, 'PUT', `${path}/visibility`, { visibility: 'tenant' })).status
        ).toBe(403)
        expect((await call(who, 'DELETE', path)).status).toBe(403)
        expect(
          (await call(who, 'PUT', `${path}/written`, { writtenOn: '2020-01-01' })).status
        ).toBe(403)
      }
    expect((await call(w.owner, 'DELETE', `${DOCS}/${w.docs.secret}`)).status).toBe(404)
    expect(await finds(w.ben, w.all)).toEqual([w.docs.open])
  })

  it("show Echo's groups to nobody", async () => {
    const w = await indexed()
    const groupId = (await groupOf(w.secret)) ?? ''
    const visitor = await person(w.tenantId, 'support', true)
    for (const who of [w.owner, w.admin, w.ann, visitor])
      for (const path of [
        '/api/groups',
        '/api/groups/types',
        '/api/groups/mine',
        '/api/members?pageSize=100',
        '/api/auth/me',
        '/api/me',
        `${DOCS}?pageSize=100`,
        `${DOCS}/${w.docs.secret}`,
      ]) {
        const text = await (await get(who, path)).text()
        expect(text, path).not.toContain(ACCESS_GROUP_TYPE)
        expect(text, path).not.toContain(groupId)
      }
  })

  it("let nobody edit, join, delete or use Echo's groups", async () => {
    const w = await indexed()
    const groupId = (await groupOf(w.secret)) ?? ''
    const [type] = await db
      .select()
      .from(groupTypes)
      .where(and(eq(groupTypes.tenantId, w.tenantId), eq(groupTypes.name, ACCESS_GROUP_TYPE)))
    const before = await inGroup(groupId)
    const tries: [string, string, unknown?][] = [
      ['GET', `/api/groups/${groupId}`],
      ['PATCH', `/api/groups/${groupId}`, { name: 'mine' }],
      ['DELETE', `/api/groups/${groupId}?force=1`],
      ['POST', `/api/groups/${groupId}/members`, { userIds: [w.owner.id] }],
      ['DELETE', `/api/groups/${groupId}/members/${w.ann.id}`],
      ['POST', '/api/groups', { groupTypeId: type?.id, name: 'mine' }],
      ['PATCH', `/api/groups/types/${type?.id}`, { name: 'mine' }],
      ['DELETE', `/api/groups/types/${type?.id}?force=1`],
    ]
    const visitor = await person(w.tenantId, 'support', true)
    for (const who of [w.owner, visitor]) {
      for (const [method, path, input] of tries)
        expect((await call(who, method, path, input)).status, `${method} ${path}`).toBe(404)
      const joined = await call(who, 'PUT', `/api/members/${w.owner.id}/groups`, {
        groupIds: [groupId],
      })
      expect(joined.status).toBe(400)
      const named = await call(who, 'POST', '/api/groups/types', { name: 'system:mine' })
      expect(named.status).toBe(400)
    }
    // Setting somebody's own groups leaves the hidden ones alone.
    await body(call(w.owner, 'PUT', `/api/members/${w.ann.id}/groups`, { groupIds: [] }))
    expect(await inGroup(groupId)).toEqual(before)
  })
})

describe('an agent run that read conversations', () => {
  it('R5: is opened by whoever asked for it, and an admin is told nothing it read', async () => {
    const w = await workspace()
    const visitor = await person(w.tenantId, 'support', true)
    const { agentRuns } = allTables(db)
    const [run] = await db
      .insert(agentRuns)
      .values({
        tenantId: w.tenantId,
        agentKey: ECHO_AGENT,
        domain: MESSAGING_ID,
        requestedByUserId: w.ann.id,
        status: 'succeeded',
        input: {},
        output: { answer: WORD },
      })
      .returning()
    const runId = run?.id ?? ''
    const list = (who: Person) =>
      body<{ items: { id: string }[] }>(get(who, '/api/agents/runs')).then(r =>
        r.items.map(item => item.id)
      )
    expect(await list(w.ann)).toEqual([runId])
    expect((await get(w.ann, `/api/agents/runs/${runId}`)).status).toBe(200)
    for (const who of [w.owner, w.admin]) {
      expect(await list(who)).toEqual([runId])
      const outline = await get(who, `/api/agents/runs/${runId}`)
      expect(outline.status).toBe(200)
      expect(await outline.text()).not.toContain(WORD)
    }
    for (const who of [w.ben, visitor]) {
      expect(await list(who)).toEqual([])
      expect((await get(who, `/api/agents/runs/${runId}`)).status).toBe(404)
    }
    for (const who of [w.owner, w.admin, w.ben, visitor]) {
      for (const path of [`/api/agents/runs/${runId}/timeline`, `/api/agents/runs/${runId}/agui`])
        expect((await get(who, path)).status, path).toBe(404)
      expect([403, 404]).toContain((await get(who, `/api/evals/export?runId=${runId}`)).status)
    }
  })

  it("R5: an admin cannot export somebody else's answer from the assistant", async () => {
    const w = await workspace()
    const { conversations, messages } = allTables(db)
    const answerTo = async (who: Person) => {
      const [chat] = await db
        .insert(conversations)
        .values({
          tenantId: w.tenantId,
          userId: who.id,
          title: 'mine',
          provider: 'anthropic',
          model: 'x',
        })
        .returning()
      const line = { tenantId: w.tenantId, conversationId: chat?.id ?? '', content: WORD }
      await db.insert(messages).values({ ...line, role: 'user', createdAt: new Date(1_000) })
      const [answer] = await db
        .insert(messages)
        .values({ ...line, role: 'assistant', createdAt: new Date(2_000) })
        .returning()
      return `/api/evals/export?messageId=${answer?.id}`
    }
    const app = await appWithChat()
    const asAdmin = async (who: Person) =>
      (await request(await answerTo(who), { headers: w.admin.headers }, { app })).status
    expect(await asAdmin(w.admin)).toBe(200)
    expect(await asAdmin(w.ann)).toBe(404)
  })

  it('R5: facts are read from a document, and never from a conversation', async () => {
    const w = await workspace()
    await setTestFeature(db, 'knowledge-facts', w.tenantId, true, w.admin.id)
    useKnowledgeEntityTypes([
      { type: 'test.animal', label: 'Animal', facts: z.object({ legs: z.number() }) },
    ])
    const env = createTestEnv()
    scriptChatClient(() => new FakeChatClient([]))
    const { knowledgeFacts } = allTables(db)
    const entity = await seedEntity(db, { tenantId: w.tenantId, type: 'test.animal', name: WORD })
    /** Reading a document for facts starts by dropping what an earlier reading found in it. */
    const isRead = async (domain?: string) => {
      const doc = await seedDocument(db, { tenantId: w.tenantId, title: `${WORD} has four legs` })
      if (domain) await db.update(documents).set({ domain }).where(eq(documents.id, doc.id))
      await seedFact(db, {
        tenantId: w.tenantId,
        entityId: entity.id,
        documentId: doc.id,
        key: 'legs',
        value: 3,
      })
      stubs(env).queue.messages.push({
        body: {
          id: crypto.randomUUID(),
          enqueuedAt: new Date().toISOString(),
          type: 'knowledge.extract',
          payload: { tenantId: w.tenantId, documentId: doc.id },
        },
      } as never)
      const [job] = await runQueuedJobs(env, db, 'knowledge.extract')
      expect(job?.outcome).toBe('ack')
      const left = await db
        .select()
        .from(knowledgeFacts)
        .where(eq(knowledgeFacts.documentId, doc.id))
      return left.length === 0
    }
    expect(await isRead()).toBe(true)
    expect(await isRead(MESSAGING_ID)).toBe(false)
    // Nor is one offered for reading, counted, or claimed: Settings speaks of the other document alone.
    const stored = async () =>
      (await body<{ facts: { documents: object } }>(get(w.admin, '/api/ai/knowledge'))).facts
    expect(await stored()).toMatchObject({ documents: { total: 1 } })
    await body(call(w.admin, 'POST', '/api/ai/knowledge/facts/read', { again: true }, env))
    const claimed = await db
      .select({ domain: documents.domain })
      .from(documents)
      .where(and(eq(documents.tenantId, w.tenantId), isNotNull(documents.factsQueuedAt)))
    expect(claimed.map(doc => doc.domain)).not.toContain(MESSAGING_ID)
  })
})
