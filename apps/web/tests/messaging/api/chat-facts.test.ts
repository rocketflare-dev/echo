/**
 * Facts kept from public channels (`@rocketflare/shared/pause-reading`, `@rocketflare/shared/remember`):
 * when a stretch of chat is read, what an edit and a deletion do, who may read what was kept, how it is
 * weighed against a document, and "@echo remember this". It pins the app's edits to kit-ai's facts.
 */
import { SOURCE_TRUST, trustRank } from '@rocketflare/kit-contracts/ai/knowledge-facts'
import { allTables } from '@rocketflare/kit-sdk/db'
import { ingestDocument } from '@rocketflare/kit-sdk/knowledge'
import { documents, tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { setTestFeature } from '@rocketflare/kit-testkit/fixtures/auth'
import {
  createTestEnv,
  json,
  type PlatformChatTurn,
  request,
  runQueuedJobs,
  scriptPlatformChat,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { makeJobCtx } from '@rocketflare/kit-testkit/unit'
import { DELETE_ACCOUNT_JOB } from '@rocketflare/shared/delete-account/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import type { Message } from '@rocketflare/shared/messages/index'
import {
  type ChatFacts,
  chatFactSourceSchema,
  chatFactsSchema,
  READ_CHAT_JOB,
  UNREAD_MAX,
} from '@rocketflare/shared/pause-reading/index'
import { REMEMBER_TOOL } from '@rocketflare/shared/remember/index'
import { and, eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  messagingFactReading,
  messagingFactStretches,
  messagingMessages,
} from '@/messaging/db/schema'
import { factsToShow } from '@/messaging/server/facts/remember'
import { sweepChat } from '@/messaging/server/facts/sweep'
import { conversation, type Person } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const { workspace, person, channel, join, send, thread, call, url } = conversation(db)
const { startJobs, finishRuns } = echoRuns(db)
const { knowledgeFacts, knowledgeEntities } = allTables(db)

const CUSTOMER = 'ask-echo.customer'
type Said = { key: string; value: string; quote: string; name?: string; type?: string }
const found = (facts: Said[]): PlatformChatTurn => ({
  toolCalls: [
    {
      name: 'submit_facts',
      input: {
        facts: facts.map(({ name = 'Kestrel', type = CUSTOMER, ...fact }) => ({
          entityType: type,
          entityName: name,
          confidence: 0.95,
          ...fact,
        })),
      },
    },
  ],
})

async function world() {
  const w = await workspace()
  const env = createTestEnv()
  /** The next readings answer these, one list each. */
  const reading = (...turns: Said[][]) => scriptPlatformChat(env, turns.map(found))
  reading([])
  await setTestFeature(db, 'knowledge-facts', w.tenantId, true, w.owner.id)
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben, w.owner, w.admin], w.ann)
  const say = (who: Person, body: string, rootId?: string, channelId = open) =>
    send(who, channelId, body, rootId, env)
  const queued = (type: string) =>
    stubs(env).queue.messages.filter(({ body }) => (body as { type: string }).type === type)
  /** As if everything so far had been said this long ago. */
  const minutesPass = async (minutes: number) => {
    const back = sql`make_interval(mins => ${minutes}::int)`
    await db
      .update(messagingMessages)
      .set({ createdAt: sql`${messagingMessages.createdAt} - ${back}` })
      .where(eq(messagingMessages.tenantId, w.tenantId))
    await db
      .update(messagingFactReading)
      .set({ lastMessageAt: sql`${messagingFactReading.lastMessageAt} - ${back}` })
      .where(eq(messagingFactReading.tenantId, w.tenantId))
  }
  const read = async () => {
    await runQueuedJobs(env, db, READ_CHAT_JOB)
    return runQueuedJobs(env, db, 'knowledge.extract')
  }
  const quiet = async () => {
    await minutesPass(16)
    return read()
  }
  const facts = async () =>
    (
      await db
        .select()
        .from(knowledgeFacts)
        .where(eq(knowledgeFacts.tenantId, w.tenantId))
        .orderBy(knowledgeFacts.createdAt)
    ).map(({ id, key, value, state, sourceKind, documentId, charStart, confirmedBy, quote }) => ({
      id,
      key,
      value,
      state,
      sourceKind,
      documentId,
      charStart,
      confirmedBy,
      quote,
    }))
  const stretches = () =>
    db
      .select({ s: messagingFactStretches, text: documents.content })
      .from(messagingFactStretches)
      .innerJoin(documents, eq(documents.id, messagingFactStretches.documentId))
      .where(eq(messagingFactStretches.tenantId, w.tenantId))
      .orderBy(messagingFactStretches.createdAt)
  const document = async (text: string) => {
    await ingestDocument(makeJobCtx({ db, env }), {
      tenantId: w.tenantId,
      userId: w.owner.id,
      source: 'test',
      title: 'Contract',
      text,
    })
    await runQueuedJobs(env, db, 'knowledge.extract')
  }
  return {
    ...w,
    env,
    reading,
    open,
    say,
    queued,
    minutesPass,
    read,
    quiet,
    facts,
    stretches,
    document,
  }
}

/** A guest in the public channel. */
async function guestIn(w: { tenantId: string; open: string }) {
  const gus = await person(w.tenantId, 'member')
  await db
    .update(tenantUsers)
    .set({ role: GUEST_ROLE as 'member' })
    .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, gus.id)))
  await join(w.tenantId, w.open, gus)
  return gus
}

const owner = (value: string, quote: string): Said => ({ key: 'account_owner', value, quote })

type W = Awaited<ReturnType<typeof world>>

describe('when a public channel is read', () => {
  it('R1: after 15 quiet minutes, once, with who said what', async () => {
    const w = await world()
    await w.say(w.ann, 'Who looks after Kestrel?')
    await w.say(w.ben, 'I do from today')
    expect(w.queued(READ_CHAT_JOB)).toHaveLength(1)
    await w.minutesPass(10)
    expect(await w.read()).toHaveLength(0)
    expect(await w.stretches()).toHaveLength(0)
    // It looks again when the pause would end.
    expect(w.queued(READ_CHAT_JOB)).toHaveLength(1)
    const calls = w.reading([owner(w.ben.name ?? '', 'I do from today')])
    await w.quiet()
    const [stretch] = await w.stretches()
    expect(stretch?.text).toContain(`${w.ann.name}: Who looks after Kestrel?\n`)
    expect(stretch?.text).toContain(`${w.ben.name}: I do from today`)
    expect(JSON.stringify(calls[0])).toContain('CHAT between colleagues')
    expect(await w.facts()).toMatchObject([
      { key: 'account_owner', state: 'accepted', sourceKind: 'chat' },
    ])
    await w.quiet()
    expect(calls).toHaveLength(1)
  })

  it('R1: a pause ends a stretch, and a thread is read by itself', async () => {
    const w = await world()
    const first = await w.say(w.ann, 'Kestrel is paused')
    await w.minutesPass(20)
    await w.say(w.ben, 'Lunch anyone?')
    await w.say(w.ben, 'They are back in May', first.id)
    await w.quiet()
    await w.read()
    const texts = (await w.stretches()).map(one => one.text ?? '')
    expect(texts).toHaveLength(3)
    expect(texts.filter(text => text.includes('Lunch'))).toHaveLength(1)
    expect(texts.find(text => text.includes('Lunch'))).not.toContain('Kestrel')
    expect(texts.find(text => text.includes('back in May'))).toContain('Kestrel is paused')
  })

  it.each([
    ['a guest still', null],
    ['gone from the workspace', 'gone'],
    ['a member by then', 'member'],
  ])('R2: nothing a guest said is read, their author %s', async (_, after) => {
    const w = await world()
    const gus = await guestIn(w)
    const root = await w.say(gus, 'Kestrel is ours alone, GUESTWORDS')
    await w.say(w.ben, 'Kestrel is paused')
    await w.say(gus, 'GUESTWORDS again', root.id)
    await w.say(w.ann, 'Paused until May', root.id)
    const theirs = and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, gus.id))
    if (after === 'gone') await db.delete(tenantUsers).where(theirs)
    if (after === 'member') await db.update(tenantUsers).set({ role: 'member' }).where(theirs)
    await w.quiet()
    await w.read()
    const texts = (await w.stretches()).map(one => one.text ?? '').join('\n')
    expect(texts).toContain('Kestrel is paused')
    expect(texts).toContain('Paused until May')
    expect(texts).not.toContain('GUESTWORDS')
    // All of it is read all the same: no job goes round again for what is passed over.
    expect(w.queued(READ_CHAT_JOB)).toHaveLength(0)
    const left = await db
      .select({ unread: messagingFactReading.unread })
      .from(messagingFactReading)
      .where(eq(messagingFactReading.tenantId, w.tenantId))
    expect(left.every(one => one.unread === 0)).toBe(true)
  })

  it('R2: a stretch of a guest’s words alone keeps nothing', async () => {
    const w = await world()
    await w.say(await guestIn(w), 'Kestrel is ours')
    await w.quiet()
    expect(await w.stretches()).toHaveLength(0)
    expect(w.queued(READ_CHAT_JOB)).toHaveLength(0)
  })

  it('R1: at 50 unread without waiting for a pause', async () => {
    const w = await world()
    for (let n = 1; n < UNREAD_MAX; n++) await w.say(w.ann, `Line ${n}`)
    await w.read()
    expect(await w.stretches()).toHaveLength(0)
    await w.say(w.ann, 'Line 50')
    await w.read()
    const [stretch] = await w.stretches()
    expect(stretch?.s.lines).toHaveLength(UNREAD_MAX)
    const [left] = await db
      .select()
      .from(messagingFactReading)
      .where(eq(messagingFactReading.tenantId, w.tenantId))
    expect(left).toMatchObject({ unread: 0, readSeq: stretch?.s.lastSeq })
  }, 30_000)

  it('R1: the hourly sweep finds one whose job was lost', async () => {
    const w = await world()
    await w.say(w.ann, 'Kestrel is paused')
    stubs(w.env).queue.messages.length = 0
    await w.minutesPass(45)
    await sweepChat({ ...makeJobCtx({ db, env: w.env }), tenantId: w.tenantId } as never)
    expect(w.queued(READ_CHAT_JOB)).toHaveLength(1)
    await w.read()
    expect(await w.stretches()).toHaveLength(1)
  })

  it('R1: the hourly sweep finds a stretch whose reading was lost', async () => {
    const w = await world()
    w.reading([{ key: 'status', value: 'paused', quote: 'Kestrel is paused' }])
    await w.say(w.ann, 'Kestrel is paused')
    await w.minutesPass(20)
    const { messages } = stubs(w.env).queue
    const sweep = () =>
      sweepChat({ ...makeJobCtx({ db, env: w.env }), tenantId: w.tenantId } as never)
    const [job] = w.queued(READ_CHAT_JOB)
    messages.length = 0
    const { readChat } = await import('@/messaging/server/facts/read-chat')
    await readChat(
      makeJobCtx({ db, env: w.env }),
      w.tenantId,
      { name: 'x' },
      (job as unknown as { body: { payload: { channelId: string; rootId: null } } }).body.payload
    )
    expect(w.queued('knowledge.extract')).toHaveLength(1)
    messages.length = 0
    await sweep()
    expect(w.queued('knowledge.extract')).toHaveLength(0)
    await db
      .update(messagingFactStretches)
      .set({ updatedAt: new Date(Date.now() - 45 * 60_000) })
      .where(eq(messagingFactStretches.tenantId, w.tenantId))
    await sweep()
    expect(w.queued('knowledge.extract')).toHaveLength(1)
    await w.read()
    expect(await w.facts()).toMatchObject([{ value: 'paused' }])
    await sweep()
    expect(w.queued('knowledge.extract')).toHaveLength(0)
  })

  it('R2: never a private channel, a direct message, Ask Echo or Echo’s own words', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    const direct = await channel(w.tenantId, 'dm', [w.ann, w.ben])
    for (const id of [closed, direct]) await w.say(w.ann, 'Kestrel is paused', undefined, id)
    expect(w.queued(READ_CHAT_JOB)).toHaveLength(0)
    // Nor when a job names one.
    stubs(w.env).queue.messages.push({
      body: {
        id: crypto.randomUUID(),
        enqueuedAt: new Date().toISOString(),
        type: READ_CHAT_JOB,
        payload: { channelId: closed, rootId: null },
      },
    } as never)
    await w.read()
    const said = await w.say(w.ann, 'Something open')
    await db
      .update(messagingMessages)
      .set({ echoState: 'answered', authorUserId: null, echoQuestionId: said.id })
      .where(eq(messagingMessages.id, said.id))
    const mine = await w.say(w.ann, 'For me alone')
    await db
      .update(messagingMessages)
      .set({
        echoState: 'answered',
        authorUserId: null,
        echoQuestionId: mine.id,
        privateToUserId: w.ann.id,
      })
      .where(eq(messagingMessages.id, mine.id))
    await w.quiet()
    expect(await w.stretches()).toHaveLength(0)
  })

  it('R2: not at all where the workspace keeps no facts', async () => {
    const w = await world()
    await setTestFeature(db, 'knowledge-facts', w.tenantId, false, w.owner.id)
    await w.say(w.ann, 'Kestrel is paused')
    await w.quiet()
    expect(await w.stretches()).toHaveLength(0)
  })
})

describe('what changes later', () => {
  async function kept() {
    const w = await world()
    const message = await w.say(w.ann, 'Priya looks after Kestrel now')
    await w.say(w.ben, 'Kestrel renews on 2027-05-01')
    w.reading([
      owner('Priya', 'Priya looks after Kestrel now'),
      { key: 'renewal_date', value: '2027-05-01', quote: 'Kestrel renews on 2027-05-01' },
    ])
    await w.quiet()
    expect(await w.facts()).toHaveLength(2)
    return { ...w, message }
  }

  it('R1: an edited message is read again after the pause', async () => {
    const w = await kept()
    const path = url(w.open, `messages/${w.message.id}`)
    const body = 'Tom looks after Kestrel now'
    expect((await call(w.ann, 'PATCH', path, { body }, w.env)).status).toBe(200)
    w.reading([owner('Tom', body)])
    await w.read()
    expect((await w.facts()).map(({ value }) => value)).toEqual(['Tom'])
  })

  it('R1: a deleted message takes what only it said, at once', async () => {
    const w = await kept()
    const gone = await call(
      w.ann,
      'DELETE',
      url(w.open, `messages/${w.message.id}`),
      undefined,
      w.env
    )
    expect(gone.status).toBeLessThan(300)
    expect((await w.facts()).map(({ key }) => key)).toEqual(['renewal_date'])
    expect((await w.stretches())[0]?.text).not.toContain('Priya')
    w.reading([{ key: 'renewal_date', value: '2027-05-01', quote: 'Kestrel renews on 2027-05-01' }])
    await w.read()
    const [left] = await w.facts()
    const [stretch] = await w.stretches()
    expect(stretch?.text?.slice(left?.charStart ?? 0)).toBe('Kestrel renews on 2027-05-01')
  })

  it('R1: deleting everything it was read from leaves nothing', async () => {
    const w = await world()
    const only = await w.say(w.ann, 'Priya looks after Kestrel')
    w.reading([owner('Priya', 'Priya looks after Kestrel')])
    await w.quiet()
    await call(w.ann, 'DELETE', url(w.open, `messages/${only.id}`), undefined, w.env)
    await w.read()
    expect(await w.facts()).toEqual([])
    expect(await w.stretches()).toEqual([])
  })
})

describe('an account that is deleted', () => {
  it('R1: leaves no name in the text facts were read from', async () => {
    const w = await world()
    await w.say(w.ben, 'Kestrel renews in May')
    await w.quiet()
    expect((await w.stretches())[0]?.text).toContain(w.ben.name)
    const gone = await request(
      '/api/me',
      { method: 'DELETE', headers: w.ben.headers },
      { env: w.env, json: { confirm: 'DELETE' } }
    )
    expect(gone.status).toBe(202)
    await runQueuedJobs(w.env, db, DELETE_ACCOUNT_JOB)
    await sweepChat({ ...makeJobCtx({ db, env: w.env }), tenantId: w.tenantId } as never)
    await w.read()
    const [left] = await w.stretches()
    expect(left?.text).toContain('Someone: Kestrel renews in May')
    expect(left?.text).not.toContain(w.ben.name)
  })
})

describe('where somebody works', () => {
  const person = (name: string, value: string, quote: string): Said => ({
    type: 'ask-echo.person',
    key: 'organisation',
    name,
    value,
    quote,
  })
  const partner = (name: string, quote: string): Said => ({
    type: 'ask-echo.partner',
    key: 'status',
    name,
    value: 'active',
    quote,
  })
  const linksOf = async (w: W) =>
    (await db.select().from(knowledgeFacts).where(eq(knowledgeFacts.tenantId, w.tenantId)))
      .filter(one => one.key === 'organisation')
      .map(one => one.valueRef)
  const read = async (w: W, body: string, ...facts: Said[]) => {
    w.reading(facts)
    await w.say(w.ben, body)
    await w.quiet()
  }

  it('R1: links to the partner, whose page lists them', async () => {
    const w = await world()
    await read(
      w,
      'Mosaic is a partner. Ben Frost works at mosaic',
      partner('Mosaic', 'Mosaic is a partner'),
      person('Ben Frost', 'mosaic', 'Ben Frost works at mosaic')
    )
    const [ref] = await linksOf(w)
    const [, type, id] = ref?.split(':') ?? []
    expect(type).toBe('ask-echo.partner')
    const res = await call(w.ann, 'GET', `/api/knowledge/entities/${type}/${id}/connections`)
    expect(JSON.stringify(await res.json())).toContain('Ben Frost')
  })

  it('R1: is linked later, once the organisation is known, and is not kept twice', async () => {
    const w = await world()
    const ben = person('Ben Frost', 'Mosaic', 'Ben Frost works at Mosaic')
    await read(w, 'Ben Frost works at Mosaic', ben)
    expect(await linksOf(w)).toEqual([null])
    await read(w, 'Mosaic is a partner', partner('Mosaic', 'Mosaic is a partner'))
    expect(await linksOf(w)).toEqual([expect.stringContaining('ask-echo.partner')])
    await read(w, 'As I said, Ben Frost works at Mosaic', ben)
    expect((await w.facts()).filter(one => one.state === 'conflicting')).toEqual([])
  })

  it('R1: stays text where two have that name', async () => {
    const w = await world()
    await read(
      w,
      'Mosaic is a partner. Mosaic is active. Ben Frost works at Mosaic',
      partner('Mosaic', 'Mosaic is a partner'),
      { key: 'status', name: 'Mosaic', value: 'active', quote: 'Mosaic is active' },
      person('Ben Frost', 'Mosaic', 'Ben Frost works at Mosaic')
    )
    expect(await linksOf(w)).toEqual([null])
  })
})

describe('what is said against what is written', () => {
  it('R1: is trusted less than any other source', () => {
    expect(Math.min(...SOURCE_TRUST.map(trustRank))).toBe(trustRank('chat'))
  })

  it('R1: never replaces or confirms a document’s fact, and the later thing said wins', async () => {
    const w = await world()
    w.reading([owner('Priya', 'Account owner: Priya')])
    await w.document('Kestrel. Account owner: Priya')
    await w.say(w.ann, 'Tom looks after Kestrel now')
    w.reading([owner('Tom', 'Tom looks after Kestrel now')])
    await w.quiet()
    expect(await w.facts()).toMatchObject([
      { value: 'Priya', state: 'conflicting', sourceKind: 'integration' },
      { value: 'Tom', state: 'conflicting', sourceKind: 'chat' },
    ])
    await w.say(w.ben, 'Kestrel is with Una from June')
    w.reading([owner('Una', 'Kestrel is with Una from June')])
    await w.quiet()
    const states = Object.fromEntries((await w.facts()).map(({ value, state }) => [value, state]))
    expect(states).toEqual({ Priya: 'conflicting', Tom: 'superseded', Una: 'conflicting' })
  })
})

describe('who reads what was kept', () => {
  async function kept() {
    const w = await world()
    const root = await w.say(w.ann, 'Kestrel?')
    const reply = await w.say(w.ben, 'Priya looks after Kestrel', root.id)
    w.reading([owner('Priya', 'Priya looks after Kestrel')])
    await w.quiet()
    const fact = (await w.facts())[0]
    if (!fact) throw new Error('nothing was kept')
    return { ...w, root, reply, fact }
  }
  const text = async (who: Person, path: string) => {
    const answer = await call(who, 'GET', path)
    return answer.status < 300 ? JSON.stringify(await json(answer)) : `${answer.status}`
  }

  it('R2: every member, and nobody of another workspace nor a visiting admin', async () => {
    const w = await kept()
    const other = await world()
    const visitor = await person(w.tenantId, 'support', true)
    const [entity] = await db
      .select({ id: knowledgeEntities.id })
      .from(knowledgeEntities)
      .where(eq(knowledgeEntities.tenantId, w.tenantId))
    const path = `/api/knowledge/entities/${CUSTOMER}/${entity?.id}`
    // Not in the channel, which is public.
    expect(await text(w.cat, path)).toContain('Priya')
    for (const who of [other.owner, visitor]) expect(await text(who, path)).not.toContain('Priya')
    const source = `/api/messaging/chat-facts/source/${w.fact.id}`
    expect(chatFactSourceSchema.parse(JSON.parse(await text(w.cat, source)))).toEqual({
      channelId: w.open,
      messageId: w.reply.id,
      rootId: w.root.id,
      seq: w.reply.seq,
    })
    for (const who of [other.owner, visitor]) expect(await text(who, source)).toMatch(/^40[34]$/)
  })

  it('R2: the stretch itself is in no list of documents and opens for nobody', async () => {
    const w = await kept()
    const id = w.fact.documentId
    for (const who of [w.owner, w.ann]) {
      expect(await text(who, '/api/ai/documents')).not.toContain(id)
      expect(await text(who, `/api/ai/documents/${id}`)).toBe('404')
      expect(await text(who, '/api/search?q=Kestrel')).not.toContain(id)
    }
  })

  it('R3: every member is told, and an owner or admin turns it off, which deletes what was kept', async () => {
    const w = await kept()
    await w.document('Nothing about anybody')
    const path = '/api/messaging/chat-facts'
    const told = async (who: Person): Promise<ChatFacts> =>
      chatFactsSchema.parse(await json(await call(who, 'GET', path)))
    expect(await told(w.cat)).toEqual({ available: true, on: true, mayChange: false })
    expect(await told(w.admin)).toMatchObject({ mayChange: true })
    expect((await call(w.ann, 'PUT', path, { on: false })).status).toBe(403)
    const visitor = await person(w.tenantId, 'support', true)
    expect((await call(visitor, 'PUT', path, { on: false })).status).toBe(403)
    const other = await world()
    await other.say(other.ann, 'Elsewhere')
    await other.quiet()
    expect((await call(w.admin, 'PUT', path, { on: false })).status).toBe(200)
    expect(await w.facts()).toEqual([])
    expect(await w.stretches()).toEqual([])
    expect(await other.stretches()).toHaveLength(1)
    await w.say(w.ann, 'Priya looks after Kestrel')
    await w.quiet()
    // On again: what was said meanwhile stays unread.
    expect((await call(w.owner, 'PUT', path, { on: true })).status).toBe(200)
    await w.quiet()
    expect(await w.stretches()).toEqual([])
  })
})

describe('"@echo remember this"', () => {
  const save = (...facts: object[]): PlatformChatTurn => ({
    toolCalls: [{ name: REMEMBER_TOOL, input: { facts } }],
  })
  const fact = (said: Message, over: object = {}) => ({
    type: CUSTOMER,
    name: 'Kestrel',
    key: 'account_owner',
    value: 'Priya',
    messageId: said.id,
    quote: 'Priya looks after Kestrel',
    ...over,
  })

  async function remember(w: W, script: PlatformChatTurn[], rootId?: string) {
    const question = await w.say(w.ann, '<@echo> remember this', rootId)
    await startJobs(w.env)
    let asked = false
    const calls = await finishRuns(w.env, w.tenantId, script, undefined, undefined, async () => {
      asked = true
    })
    const reply = async (who: Person) =>
      (await thread(who, w.open, rootId ?? question.id)).items.filter(m => m.echo).at(-1)
    return { question, calls, asked, reply }
  }

  it('R4: in a thread saves at once, and shows everyone there what it kept', async () => {
    const w = await world()
    const root = await w.say(w.ann, 'Who has Kestrel?')
    const said = await w.say(w.ben, 'Priya looks after Kestrel', root.id)
    const { asked, calls, reply } = await remember(
      w,
      [save(fact(said)), submit({ text: 'Saved.', found: false })],
      root.id
    )
    expect(asked).toBe(false)
    expect(JSON.stringify(calls[0])).toContain(said.id)
    expect(JSON.stringify(calls[0])).toContain('Who has Kestrel?')
    expect(await w.facts()).toMatchObject([
      { value: 'Priya', state: 'accepted', sourceKind: 'chat', confirmedBy: null },
    ])
    for (const who of [w.ann, w.ben]) {
      const shown = await reply(who)
      expect(shown?.body).toContain('- Kestrel, account owner: Priya')
      expect(shown?.echo?.kept).toEqual([
        { type: CUSTOMER, id: expect.any(String), name: 'Kestrel' },
      ])
      expect(shown?.echo).not.toHaveProperty('privateTo')
    }
    // Kept from that one message, and nothing else of the thread.
    expect((await w.stretches())[0]?.s.lines.map(one => one.messageId)).toEqual([said.id])
  })

  it('R4: whoever asked can correct it, and another member cannot', async () => {
    const w = await world()
    const said = await w.say(w.ben, 'Priya looks after Kestrel')
    const { reply } = await remember(w, [save(fact(said)), submit()])
    const [kept] = await w.facts()
    const review = (who: Person, body: object) =>
      call(who, 'POST', `/api/knowledge/facts/${kept?.id}/review`, body)
    expect((await review(w.ben, { action: 'reject' })).status).toBe(403)
    expect((await review(w.ann, { action: 'reject' })).status).toBe(200)
    expect(await w.facts()).toMatchObject([{ state: 'rejected' }])
    // The reply no longer leads to it.
    expect((await reply(w.ben))?.echo).not.toHaveProperty('kept')
  })

  it('R4: says so where a document disagrees', async () => {
    const w = await world()
    w.reading([owner('Tom', 'Account owner: Tom')])
    await w.document('Kestrel. Account owner: Tom')
    const said = await w.say(w.ben, 'Priya looks after Kestrel')
    const { reply } = await remember(w, [save(fact(said)), submit()])
    expect((await reply(w.ann))?.body).toContain('Priya (another source says something else)')
  })

  it('R4: in the channel reads back to the last pause', async () => {
    const w = await world()
    await w.say(w.ann, 'About the old offsite')
    await w.minutesPass(20)
    const said = await w.say(w.ben, 'Priya looks after Kestrel')
    const { calls } = await remember(w, [save(fact(said)), submit()])
    const given = JSON.stringify(calls[0]).split('The messages you may save from')[1] ?? ''
    expect(given).toContain(said.id)
    expect(given.split('The thread so far')[0]).not.toContain('old offsite')
    expect(await w.facts()).toHaveLength(1)
  })

  it('R4: what no message says is not saved', async () => {
    const w = await world()
    const said = await w.say(w.ben, 'Priya looks after Kestrel')
    const { reply } = await remember(w, [
      save(fact(said, { quote: 'Tom looks after Kestrel' })),
      submit({ text: 'I have saved it.' }),
    ])
    expect(await w.facts()).toEqual([])
    expect((await reply(w.ann))?.body).not.toContain('Kept for')
  })

  it('R4: a birthday is not saved as an email address', async () => {
    const w = await world()
    const said = await w.say(w.ben, 'Its Priya’s birthday on 12 January')
    const born = {
      type: 'ask-echo.person',
      name: 'Priya',
      key: 'email',
      quote: 'birthday on 12 January',
    }
    await remember(w, [save(fact(said, { ...born, value: 'Birthday 12 January' })), submit()])
    expect(await w.facts()).toEqual([])
  })

  it('R4: a fact given the wrong message is kept from the one that says it', async () => {
    const w = await world()
    const said = await w.say(w.ben, 'Priya looks after Kestrel')
    const other = await w.say(w.ann, 'Good to know')
    await remember(w, [save({ ...fact(said), messageId: other.id }), submit()])
    expect(await w.facts()).toMatchObject([{ value: 'Priya' }])
    expect((await w.stretches())[0]?.s.lines.map(one => one.messageId)).toEqual([said.id])
  })

  it('R4: whose customer it is, is no fact about the person', async () => {
    const w = await world()
    const said = await w.say(w.ben, 'Priya looks after Kestrel')
    const turned = { type: 'ask-echo.person', name: 'Priya', value: 'Kestrel' }
    await remember(w, [save(fact(said, turned)), submit()])
    expect(await w.facts()).toEqual([])
  })

  it('R4: whoever asks chooses what is kept: any key, about anything', async () => {
    const w = await world()
    const said = await w.say(
      w.ben,
      'Priya’s birthday is 12 January. The blue mugs go on the top shelf'
    )
    const { reply } = await remember(w, [
      save(
        fact(said, {
          type: 'ask-echo.person',
          name: 'Priya',
          key: 'birthday',
          value: '12 January',
          quote: 'birthday is 12 January',
        }),
        fact(said, {
          type: 'ask-echo.other',
          name: 'Blue mugs',
          key: 'kept_at',
          value: 'the top shelf',
          quote: 'The blue mugs go on the top shelf',
        })
      ),
      submit(),
    ])
    expect((await w.facts()).map(one => one.value).sort()).toEqual(['12 January', 'the top shelf'])
    const shown = await reply(w.ben)
    expect(shown?.body).toContain('- Priya, birthday: 12 January')
    expect(shown?.body).toContain('- Blue mugs, kept at: the top shelf')
    for (const { type, id } of shown?.echo?.kept ?? [])
      expect((await call(w.ben, 'GET', `/api/knowledge/entities/${type}/${id}`)).status).toBe(200)
    expect(shown?.echo?.kept).toHaveLength(2)
  })

  it('R1: what is read by itself keeps only the declared kinds', async () => {
    const w = await world()
    w.reading([
      {
        type: 'ask-echo.other',
        name: 'Blue mugs',
        key: 'note',
        value: 'top shelf',
        quote: 'top shelf',
      },
      { type: 'ask-echo.person', name: 'Priya', key: 'birthday', value: '12 Jan', quote: '12 Jan' },
    ])
    await w.say(w.ben, 'Mugs: top shelf. Priya was born on 12 Jan')
    await w.quiet()
    expect(await w.stretches()).toHaveLength(1)
    expect(await w.facts()).toEqual([])
  })

  it('R4: the card, where a workspace has every tool ask, shows each fact in words', () => {
    expect(factsToShow({ facts: [fact({ id: crypto.randomUUID() } as Message)] })).toEqual([
      { name: 'Kestrel: account owner', value: 'Priya (from “Priya looks after Kestrel”)' },
    ])
  })

  it('R2: is not offered in a private channel, nor while it is off', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    const offered = async (channelId: string) => {
      await w.say(w.ann, '<@echo> remember this', undefined, channelId)
      await startJobs(w.env)
      const [first] = await finishRuns(w.env, w.tenantId, [submit()])
      return JSON.stringify(first?.tools).includes(REMEMBER_TOOL)
    }
    expect(await offered(w.open)).toBe(true)
    expect(await offered(closed)).toBe(false)
    await call(w.owner, 'PUT', '/api/messaging/chat-facts', { on: false })
    expect(await offered(w.open)).toBe(false)
  })

  it('R4: an answer from a kept fact leads to the message that said it', async () => {
    const w = await world()
    const said = await w.say(w.ben, 'Priya looks after Kestrel')
    w.reading([owner('Priya', 'Priya looks after Kestrel')])
    await w.quiet()
    const [kept] = await w.facts()
    const question = await w.say(w.ann, '<@echo> who has Kestrel?')
    await startJobs(w.env)
    await finishRuns(w.env, w.tenantId, [
      { toolCalls: [{ name: 'lookup_facts', input: { entity: 'Kestrel' } }] },
      submit({ sourceIds: [kept?.documentId ?? ''] }),
    ])
    const reply = (await thread(w.ben, w.open, question.id)).items.at(-1)
    expect(JSON.stringify(reply?.echo?.sources)).toContain(said.id)
    expect(reply?.body).not.toContain('privately')
  })
})
