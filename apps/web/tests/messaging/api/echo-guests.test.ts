/**
 * Echo where a guest reads (`docs/app/at-echo.md`, "Guests"): a guest never asks it, and a member asking
 * there is answered from that conversation alone. Told from what the model was sent and offered.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import { setTestFeature } from '@rocketflare/kit-testkit/fixtures/auth'
import {
  seedDocument,
  seedEntity,
  seedFact,
} from '@rocketflare/kit-testkit/fixtures/knowledge-facts'
import {
  createTestEnv,
  createTestSession,
  createTestUser,
  linkUserToTenant,
  type PlatformChatTurn,
  request,
  sessionCookieHeader,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { fakeVendor } from '@rocketflare/kit-testkit/integrations'
import { privateLine } from '@rocketflare/shared/echo-tools/index'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ECHO_SAYS } from '@/messaging/server/echo/reply'
import { conversation, type Person } from './conversation'
import { echoRuns, engineDown, submit } from './echo-runs'

const db = setupTestDatabase()
const { workspace, channel, join, send, thread, call } = conversation(db)
const { startJobs, finishRuns, runsOf } = echoRuns(db)

const WORD = 'zeppelin'
const vendor = fakeVendor({
  hosts: ['api.search.brave.com'],
  routes: {
    'GET /res/v1/web/search': {
      web: { results: [{ title: 'News', url: 'https://news.example.com/a', description: 'x' }] },
    },
  },
})
beforeEach(() => vi.stubGlobal('fetch', vendor.fetch))
afterEach(() => vi.unstubAllGlobals())

const use = (name: string, input: unknown): PlatformChatTurn => ({ toolCalls: [{ name, input }] })
const search = use('search_messages', { query: WORD })
const searchWeb = use('web_search', { query: 'news' })
const DOCUMENT_TOOL = /search_knowledge|list_documents|get_document|lookup_facts/

async function guestOf(tenantId: string): Promise<Person> {
  const user = await createTestUser(db)
  await linkUserToTenant(db, user.id, tenantId, 'guest' as 'member')
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, name: user.name, headers }
}

/**
 * A public channel, a private one Ann shares with Cat and the one a guest may be in, each holding a
 * message with the word; an open document with a fact; and web search on the workspace's own key.
 */
async function world({ guest = true } = {}) {
  const w = await workspace()
  const { tenantId, ann, ben, cat } = w
  const env = createTestEnv({
    FEATURES_ENABLED: 'integrations',
    OAUTH_ENCRYPTION_KEY: 'testkit-integrations-key-0123456789-abcdefghijklmnopqrstuvwxyz',
  })
  const gus = await guestOf(tenantId)
  const open = await channel(tenantId, 'public', [ann, ben], ann)
  const other = await channel(tenantId, 'private', [ann, cat], ann)
  const room = await channel(tenantId, 'private', [ann, ben], ann)
  if (guest) await join(tenantId, room, gus)
  const said = async (channelId: string, label: string) =>
    (await send(ann, channelId, `${WORD} ${label}`, undefined, env)).id
  const ids = {
    open: await said(open, 'OPENFACT'),
    other: await said(other, 'OTHERFACT'),
    room: await said(room, 'ROOMFACT'),
  }

  const document = await seedDocument(db, { tenantId, title: `${WORD} DOCFACT` })
  await db.insert(allTables(db).chunks).values({
    tenantId,
    documentId: document.id,
    seq: 0,
    text: `${WORD} DOCFACT`,
    embedding: Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0)),
  })
  await setTestFeature(db, 'knowledge-facts', tenantId, true, w.owner.id)
  const entity = await seedEntity(db, { tenantId, type: 'ask-echo.customer', name: 'Brightside' })
  await seedFact(db, {
    tenantId,
    entityId: entity.id,
    entityType: 'ask-echo.customer',
    key: 'account_owner',
    value: 'KEPTFACT',
    quote: 'KEPTFACT',
    documentId: document.id,
  })

  const web = (path: string, method: string, json: unknown) =>
    request(`/api/integrations/web/${path}`, { method, headers: w.admin.headers }, { env, json })
  const settings = { provider: 'brave' }
  expect((await web('installation', 'PUT', { enabled: true, settings })).status).toBe(200)
  const given = await web('connections', 'POST', {
    method: 'api_key',
    owner: 'org',
    fields: { apiKey: 'k1' },
  })
  expect(given.ok).toBe(true)

  /** `who` asks in `channelId`, and Echo goes through the script. */
  async function ask(
    script: PlatformChatTurn[],
    {
      who = ann,
      channelId = room,
      rootId,
      whileThinking,
    }: {
      who?: Person
      channelId?: string
      rootId?: string
      whileThinking?: () => Promise<unknown>
    } = {}
  ) {
    const question = await send(who, channelId, `<@echo> ${WORD}?`, rootId, env)
    await startJobs(env)
    const calls = await finishRuns(env, tenantId, script, undefined, whileThinking)
    const top = rootId ?? question.id
    const reply = async (reader: Person = who) =>
      (await thread(reader, channelId, top)).items.filter(m => m.echo).at(-1)
    return {
      question,
      reply,
      /** Everything the model was sent, its tools' results included. */
      sent: JSON.stringify(calls.map(one => one.messages)),
      offered: JSON.stringify(calls[0]?.tools),
      /** What the model's own searches gave it. */
      found: JSON.stringify(
        calls.at(-1)?.messages.filter(one => (one as { role?: string }).role === 'tool')
      ),
    }
  }
  return { ...w, env, gus, open, other, room, ids, document, ask }
}

const everything = (documentId: string) => [
  search,
  use('search_knowledge', { query: WORD }),
  use('get_document', { documentId }),
  use('lookup_facts', { entity: 'Brightside' }),
]
const ELSEWHERE = /OPENFACT|OTHERFACT|DOCFACT|KEPTFACT/

describe('a member asking where a guest reads', () => {
  it('R7: is answered from that conversation alone: nothing else reaches the model', async () => {
    const w = await world()
    const { sent, offered, reply } = await w.ask([
      ...everything(w.document.id),
      submit({ sourceIds: [w.ids.room, w.ids.open, w.document.id] }),
    ])
    expect(sent).toContain('ROOMFACT')
    expect(sent).not.toMatch(ELSEWHERE)
    expect(offered).toContain('search_messages')
    expect(offered).not.toMatch(DOCUMENT_TOOL)
    expect(offered).not.toContain('remember_facts')
    const theirs = await reply(w.ann)
    expect(theirs?.echo?.sources.map(one => one.id)).toEqual([w.ids.room])
    expect(theirs?.echo?.documents).toBeUndefined()
  })

  it('R7: an answer from the conversation is everyone’s there, the guest’s too', async () => {
    const w = await world()
    const { reply } = await w.ask([search, submit()])
    for (const reader of [w.ben, w.gus]) {
      const theirs = await reply(reader)
      expect(theirs?.body).toBe('It flies on Friday.')
      expect(theirs?.echo?.privateTo).toBeUndefined()
      // What it cost is the workspace's own business.
      expect(Boolean(theirs?.echo?.spent)).toBe(reader === w.ben)
    }
  })

  it('R7: finds only the people in that conversation, and the answer is then the asker’s', async () => {
    const w = await world()
    const { users } = allTables(db)
    await db.update(users).set({ name: 'Nobody Roomer' }).where(eq(users.id, w.ben.id))
    await db.update(users).set({ name: 'Nobody Elsewhere' }).where(eq(users.id, w.cat.id))
    const { sent, reply } = await w.ask([use('find_people', { name: 'Nobody' }), submit()])
    expect(sent).toContain('Nobody Roomer')
    expect(sent).not.toContain('Nobody Elsewhere')
    // Addresses, which a guest does not see.
    expect((await reply(w.gus))?.body).toBe(privateLine(w.ann.name))
  })

  it('R7: an answer that used a service the whole workspace shares is the asker’s', async () => {
    const w = await world()
    const { reply } = await w.ask([searchWeb, submit({ text: 'All quiet.' })])
    expect((await reply(w.ann))?.body).toBe('All quiet.')
    for (const reader of [w.ben, w.gus])
      expect((await reply(reader))?.body).toBe(privateLine(w.ann.name))
  })

  it('R7: a guest who joins while Echo thinks does not read what it drew from elsewhere', async () => {
    const w = await world({ guest: false })
    const { sent, reply } = await w.ask(
      [submit({ text: 'OPENFACT it is.', sourceIds: [w.ids.open] })],
      { whileThinking: () => join(w.tenantId, w.room, w.gus) }
    )
    expect(sent).toContain('OPENFACT')
    const mine = await reply(w.ann)
    expect(mine?.body).toBe('OPENFACT it is.')
    // Theirs alone, with the sources it was made with.
    expect(mine?.echo?.sources.map(one => one.id)).toEqual([w.ids.open])
    for (const reader of [w.ben, w.gus]) {
      const theirs = await reply(reader)
      expect(theirs?.body).toBe(privateLine(w.ann.name))
      expect(JSON.stringify(theirs)).not.toContain('OPENFACT')
    }
  })

  it('R7: a search made after a guest joined is already narrowed', async () => {
    const w = await world({ guest: false })
    const late = await w.ask([search, submit()], {
      // The first search has been made; this one has not.
      whileThinking: () => join(w.tenantId, w.room, w.gus),
    })
    expect(late.found).toContain('ROOMFACT')
    expect(late.found).not.toMatch(ELSEWHERE)
  })

  it('R7: without a guest the reach, the tools and who reads are as before', async () => {
    const w = await world({ guest: false })
    const { sent, offered, reply } = await w.ask([
      ...everything(w.document.id),
      searchWeb,
      submit(),
    ])
    expect(sent).toContain('OPENFACT')
    expect(sent).toContain('DOCFACT')
    expect(sent).toContain('KEPTFACT')
    expect(sent).not.toContain('OTHERFACT')
    expect(offered).toContain('search_knowledge')
    expect((await reply(w.ben))?.echo?.privateTo).toBeUndefined()
  })

  it('R7: a guest in one conversation narrows no other', async () => {
    const w = await world()
    const { sent } = await w.ask([search, submit()], { channelId: w.open })
    expect(sent).toContain('OPENFACT')
  })
})

describe('in a public channel with a guest', () => {
  it('R1: a member is answered from that channel alone, and the guest reads it', async () => {
    const w = await world({ guest: false })
    await join(w.tenantId, w.open, w.gus)
    const second = await channel(w.tenantId, 'public', [w.ann], w.ann)
    await send(w.ann, second, `${WORD} SECONDFACT`, undefined, w.env)
    const { sent, offered } = await w.ask([...everything(w.document.id), submit()], {
      channelId: w.open,
    })
    expect(sent).toContain('OPENFACT')
    expect(sent).not.toMatch(/SECONDFACT|OTHERFACT|ROOMFACT|DOCFACT|KEPTFACT/)
    expect(offered).not.toMatch(DOCUMENT_TOOL)
    expect(offered).not.toContain('remember_facts')
    const { reply } = await w.ask([search, submit()], { channelId: w.open })
    expect((await reply(w.gus))?.body).toBe('It flies on Friday.')
  })

  it('R1: one who joins while Echo thinks does not read what it drew from elsewhere', async () => {
    const w = await world({ guest: false })
    const second = await channel(w.tenantId, 'public', [w.ann], w.ann)
    const { id } = await send(w.ann, second, `${WORD} SECONDFACT`, undefined, w.env)
    const { reply } = await w.ask([submit({ text: 'SECONDFACT it is.', sourceIds: [id] })], {
      channelId: w.open,
      whileThinking: () => join(w.tenantId, w.open, w.gus),
    })
    expect((await reply(w.ann))?.body).toBe('SECONDFACT it is.')
    expect((await reply(w.gus))?.body).toBe(privateLine(w.ann.name))
  })
})

describe('a guest does not ask Echo', () => {
  const replies = async (w: Awaited<ReturnType<typeof world>>, rootId: string) =>
    (await thread(w.ann, w.room, rootId)).items.filter(m => m.echo)

  it('R5: their @echo is an ordinary message: no reply and no run', async () => {
    const w = await world()
    const message = await send(w.gus, w.room, '<@echo> what did they say?', undefined, w.env)
    await startJobs(w.env)
    expect(await replies(w, message.id)).toEqual([])
    expect(await runsOf(w.tenantId)).toEqual([])
  })

  it('R5: nor does their reply, in a thread Echo is in', async () => {
    const w = await world()
    const { question } = await w.ask([submit()])
    await send(w.gus, w.room, 'and after that?', question.id, w.env)
    await send(w.gus, w.room, '<@echo> and after that?', question.id, w.env)
    await startJobs(w.env)
    expect(await replies(w, question.id)).toHaveLength(1)
    expect(await runsOf(w.tenantId)).toHaveLength(1)
  })

  it('R5: a question queued for somebody who is now a guest starts no run', async () => {
    const w = await world()
    const question = await engineDown(w.env, () =>
      send(w.ben, w.room, '<@echo> well?', undefined, w.env)
    )
    const { tenantUsers } = allTables(db)
    await db
      .update(tenantUsers)
      .set({ role: 'guest' })
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, w.ben.id)))
    await startJobs(w.env)
    expect(await runsOf(w.tenantId)).toEqual([])
    expect((await replies(w, question.id)).map(m => m.body)).toEqual([ECHO_SAYS.unreadable])
  })

  it('R5: and has no Ask Echo of their own', async () => {
    const w = await world()
    const path = '/api/messaging/direct-messages/echo'
    const made = await call(w.gus, 'POST', path, undefined, w.env)
    expect(made.status).toBe(403)
  })
})
