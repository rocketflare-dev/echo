/**
 * A file sent in a message, added to the Knowledge base: who may add it, who then finds it, by every way in
 * the kit has to a document, and what takes it away again (`src/messaging/server/files/knowledge.ts`).
 */
import { documents, files } from '@rocketflare/kit-sdk/schema-symbols'
import { setTestFeature } from '@rocketflare/kit-testkit/fixtures/auth'
import {
  createTestEnv,
  directUpload,
  json,
  type PlatformChatTurn,
  runQueuedJobs,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { channelSchema } from '@rocketflare/shared/channels/index'
import { messageFileSchema } from '@rocketflare/shared/files/index'
import {
  type FileKnowledge,
  fileKnowledgeSchema,
  fileKnowledgeUrl,
  KNOWLEDGE_FILE_MAX_BYTES,
} from '@rocketflare/shared/files/knowledge'
import { sentMessageSchema } from '@rocketflare/shared/messages/index'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { conversation, type Person } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const { workspace, channel, url, call, thread, send } = conversation(db)
const { answer } = echoRuns(db)
const DOCS = '/api/ai/documents'
/** In every file's text, and in nothing else. */
const WORD = 'zeppelin'

async function world(kind: 'public' | 'private') {
  const w = await workspace()
  const env = createTestEnv()
  const room = await channel(w.tenantId, kind, [w.ann, w.ben], w.ann)
  const upload = async (who: Person, file = {}, channelId = room) => {
    const one = { bytes: `${WORD} terms`, name: 'terms.txt', type: 'text/plain', ...file }
    const res = await directUpload(env, who.headers, 'messaging.file', one, {
      channelId,
      name: one.name,
    })
    expect(res.status).toBe(201)
    return messageFileSchema.parse(await json(res))
  }
  const share = async (who: Person, file = {}, channelId = room) => {
    const { id } = await upload(who, file, channelId)
    const body = { clientId: crypto.randomUUID(), body: '', fileIds: [id] }
    const sent = await call(who, 'POST', url(channelId), body, env)
    return { id, messageId: sentMessageSchema.parse(await json(sent)).id }
  }
  const ask = (who: Person, method: 'GET' | 'POST' | 'DELETE', id: string) =>
    call(who, method, fileKnowledgeUrl(id), undefined, env)
  const state = async (who: Person, method: 'GET' | 'POST' | 'DELETE', id: string) =>
    fileKnowledgeSchema.parse(await json(await ask(who, method, id)))
  const document = async (fileId: string) =>
    (
      await db
        .select()
        .from(documents)
        .where(and(eq(documents.tenantId, w.tenantId), eq(documents.externalId, fileId)))
    )[0]
  /** Whether this person meets the document, asked of every way in; they must all agree. */
  const finds = async (who: Person, fileId: string) => {
    const doc = await document(fileId)
    if (!doc) throw new Error('no document')
    const seen = new Set<boolean>()
    for (const path of [
      `${DOCS}/${doc.id}`,
      `${DOCS}/${doc.id}/content`,
      `/api/files/${doc.fileId}`,
    ])
      seen.add((await call(who, 'GET', path, undefined, env)).status === 200)
    const holds = async (res: Promise<Response>) => (await (await res).text()).includes(doc.id)
    seen.add(await holds(call(who, 'GET', DOCS, undefined, env)))
    seen.add(await holds(call(who, 'POST', `${DOCS}/search`, { query: WORD, limit: 20 }, env)))
    expect([...seen]).toHaveLength(1)
    return seen.has(true)
  }
  return { ...w, env, room, upload, share, ask, state, document, finds }
}

const use = (name: string, input: unknown): PlatformChatTurn => ({ toolCalls: [{ name, input }] })

describe('adding a file', () => {
  it('R2: from a public channel it is a document of the whole workspace, added once', async () => {
    const w = await world('public')
    const { id } = await w.share(w.ann)
    expect(await w.state(w.ben, 'GET', id)).toEqual<FileKnowledge>({
      readers: 'workspace',
      added: false,
      documentId: null,
      mayRemove: false,
    })
    const added = await w.state(w.ben, 'POST', id)
    const doc = await w.document(id)
    expect(doc).toMatchObject({ title: 'terms', domain: 'core', visibility: 'tenant' })
    expect(added).toEqual({
      readers: 'workspace',
      added: true,
      documentId: doc?.id,
      mayRemove: true,
    })
    expect((await w.state(w.ann, 'POST', id)).documentId).toBe(doc?.id)
    for (const who of [w.ann, w.ben, w.owner, w.admin]) expect(await w.finds(who, id)).toBe(true)
  })

  it("R2: a picture, a file nothing can read, one not sent yet and another person's are refused", async () => {
    const w = await world('private')
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
    const picture = await w.share(w.ann, { bytes: png, name: 'a.png', type: 'image/png' })
    const archive = await w.share(w.ann, { name: 'a.zip', type: 'application/zip' })
    for (const { id } of [picture, archive])
      expect((await w.ask(w.ann, 'POST', id)).status).toBe(415)
    const unsent = await w.upload(w.ann)
    expect((await w.ask(w.ann, 'POST', unsent.id)).status).toBe(404)
    const { id } = await w.share(w.ann)
    const other = await workspace()
    for (const who of [w.owner, w.admin, other.ann])
      for (const method of ['GET', 'POST', 'DELETE'] as const)
        expect((await w.ask(who, method, id)).status).toBe(404)
  })

  it('R4: takes 25 MB, five times what the kit did, and says no to more', async () => {
    expect(KNOWLEDGE_FILE_MAX_BYTES).toBe(25 * 1024 * 1024)
    const w = await world('public')
    const { id } = await w.share(w.ann)
    const sized = (sizeBytes: number) => db.update(files).set({ sizeBytes }).where(eq(files.id, id))
    await sized(KNOWLEDGE_FILE_MAX_BYTES + 1)
    expect((await w.ask(w.ann, 'POST', id)).status).toBe(413)
    await sized(KNOWLEDGE_FILE_MAX_BYTES)
    expect((await w.ask(w.ann, 'POST', id)).status).toBe(201)
  })
})

describe('a file of a private conversation', () => {
  it('R3: is found by the people in it, and by nobody else, whatever their role', async () => {
    const w = await world('private')
    const { id } = await w.share(w.ann)
    expect(await w.state(w.ben, 'POST', id)).toMatchObject({ readers: 'conversation', added: true })
    for (const who of [w.ann, w.ben]) expect(await w.finds(who, id)).toBe(true)
    for (const who of [w.owner, w.admin]) expect(await w.finds(who, id)).toBe(false)
    // Nobody can open it to others, or delete it, from the Documents page.
    const doc = await w.document(id)
    const page = `${DOCS}/${doc?.id}`
    for (const who of [w.ann, w.ben, w.owner, w.admin]) {
      const shared = await call(who, 'PUT', `${page}/visibility`, { visibility: 'tenant' }, w.env)
      expect([403, 404]).toContain(shared.status)
      expect([403, 404]).toContain((await call(who, 'DELETE', page, undefined, w.env)).status)
    }
    expect(await w.finds(w.ann, id)).toBe(true)
  })

  it('R3: is lost at once by someone who leaves, even whoever added it, and found by who joins', async () => {
    const w = await world('private')
    const { id } = await w.share(w.ann)
    await w.state(w.ben, 'POST', id)
    await call(w.ben, 'POST', `/api/messaging/channels/${w.room}/leave`, undefined, w.env)
    expect(await w.finds(w.ben, id)).toBe(false)
    const joined = { userIds: [w.owner.id] }
    const res = await call(
      w.ann,
      'POST',
      `/api/messaging/channels/${w.room}/members`,
      joined,
      w.env
    )
    expect(res.status).toBeLessThan(300)
    expect(await w.finds(w.owner, id)).toBe(true)
  })

  it('R3: gives no facts, which would show its names to admins', async () => {
    const w = await world('private')
    await setTestFeature(db, 'knowledge-facts', w.tenantId, true, w.owner.id)
    const { id } = await w.share(w.ann)
    await w.state(w.ann, 'POST', id)
    await runQueuedJobs(w.env, db, 'knowledge.extract')
    expect(JSON.stringify(stubs(w.env).ai?.runs)).not.toContain('submit_facts')
    // The same file in a public channel is read for them.
    const open = await channel(w.tenantId, 'public', [w.ann], w.ann)
    const other = await w.share(w.ann, {}, open)
    await w.state(w.ann, 'POST', other.id)
    await runQueuedJobs(w.env, db, 'knowledge.extract')
    const reads = stubs(w.env).ai?.runs.filter(r =>
      JSON.stringify(r.inputs).includes('submit_facts')
    )
    // Read by a model that is good at it, told to think little; what Settings shows is the same one.
    const model = '@cf/deepseek-ai/deepseek-v4.1-flash-1214'
    expect(reads?.map(r => [r.model, r.inputs.reasoning_effort])).toEqual(
      reads?.map(() => [model, 'low'])
    )
    expect(reads?.length).toBeGreaterThan(0)
    const listed = await (
      await call(w.owner, 'GET', '/api/ai/agent-models', undefined, w.env)
    ).text()
    expect(
      JSON.parse(listed).items.find(
        (i: { promptKey: string }) => i.promptKey === 'knowledge-extract'
      ).effective
    ).toMatchObject({ source: 'platform', model })
  })

  it("R3: Echo uses it in that conversation and in a member's own, and nowhere else", async () => {
    const w = await world('private')
    const { id } = await w.share(w.ann)
    await w.state(w.ann, 'POST', id)
    const doc = await w.document(id)
    const link = [{ id: doc?.id, title: 'terms' }]
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben, w.owner], w.ann)
    // Something for it to look in, everywhere.
    const other = await w.share(w.ann, { bytes: 'opening hours', name: 'hours.txt' }, open)
    await w.state(w.ann, 'POST', other.id)
    const own = async (who: Person) =>
      channelSchema.parse(
        await json(await call(who, 'POST', '/api/messaging/direct-messages/echo', undefined, w.env))
      ).id
    const asked = async (who: Person, channelId: string, readers: Person[]) => {
      const question = await send(who, channelId, `<@echo> ${WORD}?`, undefined, w.env)
      const calls = await answer(w.env, w.tenantId, [
        use('search_knowledge', { query: WORD }),
        use('list_documents', {}),
        use('get_document', { documentId: doc?.id }),
        submit({ sourceIds: [doc?.id] }),
      ])
      const linked = []
      for (const reader of readers) {
        const { items } = await thread(reader, channelId, question.id)
        linked.push(items.find(m => m.echo)?.echo?.documents)
      }
      return { read: JSON.stringify(calls.at(-1)).includes(`${WORD} terms`), linked }
    }
    expect(await asked(w.ann, w.room, [w.ann, w.ben])).toEqual({ read: true, linked: [link, link] })
    expect(await asked(w.ben, await own(w.ben), [w.ben])).toEqual({ read: true, linked: [link] })
    expect(await asked(w.ann, open, [w.ann])).toEqual({ read: false, linked: [undefined] })
    expect(await asked(w.owner, await own(w.owner), [w.owner])).toEqual({
      read: false,
      linked: [undefined],
    })
    const second = await channel(w.tenantId, 'private', [w.ann, w.owner], w.ann)
    expect(await asked(w.ann, second, [w.ann])).toEqual({ read: false, linked: [undefined] })
  })
})

describe('taking it out', () => {
  it.each(['public', 'private'] as const)(
    'R2: deleting the message of a %s conversation takes its document too, copy and all',
    async kind => {
      const w = await world(kind)
      const { id, messageId } = await w.share(w.ann)
      await w.state(w.ben, 'POST', id)
      const doc = await w.document(id)
      await call(w.ann, 'DELETE', `${url(w.room)}/${messageId}`, undefined, w.env)
      expect(await w.document(id)).toBeUndefined()
      expect(
        await db
          .select()
          .from(files)
          .where(eq(files.id, doc?.fileId ?? ''))
      ).toEqual([])
    }
  )

  it('R2: whoever added it or sent it may, and nobody else', async () => {
    const w = await world('public')
    const { id } = await w.share(w.ann)
    await w.state(w.ben, 'POST', id)
    expect((await w.ask(w.owner, 'DELETE', id)).status).toBe(403)
    expect(await w.state(w.ann, 'DELETE', id)).toMatchObject({ added: false, documentId: null })
    await w.state(w.ben, 'POST', id)
    expect(await w.state(w.ben, 'DELETE', id)).toMatchObject({ added: false })
    expect(await w.document(id)).toBeUndefined()
  })
})
