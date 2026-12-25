/**
 * Ask Echo, a person's own conversation with it: who can be in it, what asking there reaches, that
 * nothing said in it goes anywhere else, and Clear.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import {
  createExecutionContext,
  createTestEnv,
  directUpload,
  json,
  type PlatformChatCall,
  request,
  runCron,
  runQueuedJobs,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { ASK_ECHO_JOB } from '@rocketflare/shared/at-echo/index'
import { channelSchema } from '@rocketflare/shared/channels/index'
import { messageFileSchema } from '@rocketflare/shared/files/index'
import {
  DELETE_FILES_JOB,
  INDEX_THREAD_JOB,
  MESSAGING_ID,
} from '@rocketflare/shared/messaging/index'
import { and, eq, inArray } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  messagingChannelMembers,
  messagingChannels,
  messagingMessages,
  messagingReactions,
} from '@/messaging/db/schema'
import { ECHO_SAYS } from '@/messaging/server/echo/reply'
import { conversation, type Person, told } from './conversation'
import { echoRuns, search, submit } from './echo-runs'

const db = setupTestDatabase()
const { person, workspace, channel, send, leave, call, post, page, thread, changes, url } =
  conversation(db)
const { startJobs, finishRuns, answer } = echoRuns(db)
type Env = ReturnType<typeof createTestEnv>
const MINE = '/api/messaging/direct-messages/echo'

const open = async (who: Person, env: Env = createTestEnv()) => {
  const res = await call(who, 'POST', MINE, undefined, env)
  expect(res.status).toBeLessThan(300)
  return channelSchema.parse(await json(res)).id
}
const clear = (who: Person, env: Env = createTestEnv()) =>
  call(who, 'POST', `${MINE}/clear`, undefined, env)
const switchOff = (tenantId: string) =>
  db.insert(allTables(db).domainSettings).values({ tenantId, domain: 'ask-echo', enabled: false })

const lastReply = async (who: Person, channelId: string, rootId: string) => {
  const found = (await thread(who, channelId, rootId)).items.filter(m => m.echo).at(-1)
  if (!found) throw new Error('no reply of Echo’s')
  return found
}
/** What the model was given: the prompt's and its tools' words, never the script's own. */
const heard = (calls: PlatformChatCall[]) =>
  JSON.stringify(
    calls.flatMap(c =>
      (c.messages as { role: string; content?: unknown }[])
        .filter(m => m.role !== 'assistant')
        .map(m => m.content)
    )
  )

/** Ask, and take it to its answer. */
async function ask(
  tenantId: string,
  who: Person,
  channelId: string,
  body: string,
  script = [search('zeppelin'), submit()],
  rootId?: string
) {
  const env = createTestEnv()
  const question = await send(who, channelId, body, rootId, env)
  const calls = await answer(env, tenantId, script)
  const reply = await lastReply(who, channelId, rootId ?? question.id)
  return { env, question, calls, reply }
}

async function world() {
  const w = await workspace()
  const general = await channel(w.tenantId, 'public', [w.ann, w.ben, w.cat], w.ann)
  const secret = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
  const other = await channel(w.tenantId, 'private', [w.ann, w.cat], w.ann)
  const dm = await channel(w.tenantId, 'dm', [w.ann, w.cat], w.ann)
  const fact = await send(w.ben, secret, 'The zeppelin password is SECRETFACT')
  return { ...w, general, secret, other, dm, fact }
}

describe('R15: one conversation each', () => {
  it('R15: is made once, even by two requests at once, and is in no list', async () => {
    const w = await workspace()
    const env = createTestEnv()
    const both = await Promise.all([
      call(w.ann, 'POST', MINE, undefined, env),
      call(w.ann, 'POST', MINE, undefined, env),
    ])
    expect(both.map(r => r.status).sort()).toEqual([200, 201])
    const [first, second] = await Promise.all(
      both.map(async r => channelSchema.parse(await json(r)))
    )
    expect(first?.id).toBe(second?.id)
    expect(first).toMatchObject({
      kind: 'dm',
      withEcho: true,
      name: null,
      people: [],
      unread: false,
    })

    const listed = await call(w.ann, 'GET', '/api/messaging/channels')
    expect(JSON.stringify(await json(listed))).not.toContain(first?.id)
    expect(await open(w.ben)).not.toBe(first?.id)
    expect((await request(MINE, { method: 'POST' }, { env })).status).toBe(401)
  })

  it('R15: nobody else is ever in it, by any route', async () => {
    const w = await workspace()
    const mine = await open(w.ann)
    const elsewhere = await workspace()
    for (const who of [w.ben, w.admin, w.owner, elsewhere.ann]) {
      for (const [method, path, body] of [
        ['GET', `/api/messaging/channels/${mine}`],
        ['GET', url(mine)],
        ['POST', url(mine, 'join')],
        ['POST', url(mine, 'members'), { userIds: [who.id] }],
      ] as const)
        expect((await call(who, method, path, body)).status).toBe(404)
    }
    const add = await call(w.ann, 'POST', url(mine, 'members'), { userIds: [w.ben.id] })
    expect(add.status).toBe(403)
    expect(await json(add)).toMatchObject({ code: 'direct_message_fixed' })
    expect((await call(w.ann, 'POST', url(mine, 'leave'))).status).toBe(403)
    const members = await db
      .select({ id: messagingChannelMembers.userId })
      .from(messagingChannelMembers)
      .where(eq(messagingChannelMembers.channelId, mine))
    expect(members).toEqual([{ id: w.ann.id }])

    const support = await person(w.tenantId, 'support')
    expect((await call(support, 'POST', MINE)).status).toBe(403)
    expect((await clear(support)).status).toBe(403)
  })

  it('R9: while Ask Echo is off it cannot be opened, cleared or written in, only read', async () => {
    const w = await workspace()
    const mine = await open(w.ann)
    await send(w.ann, mine, 'before')
    await switchOff(w.tenantId)
    for (const res of [
      await call(w.ann, 'POST', MINE),
      await clear(w.ann),
      await post(w.ann, mine, 'after'),
    ]) {
      expect(res.status).toBe(404)
      expect(await json(res)).toMatchObject({ code: 'domain_unavailable' })
    }
    expect((await page(w.ann, mine)).items.map(m => m.body)).toEqual(['before'])
  })
})

describe('R16: a thread each', () => {
  it('R16: each question starts a thread, a reply asks again, and other threads are unheard', async () => {
    const w = await workspace()
    const mine = await open(w.ann)
    const first = await ask(w.tenantId, w.ann, mine, 'remember WALRUS', [submit()])
    expect(first.question.thread?.replyCount).toBe(1)

    const second = await ask(w.tenantId, w.ann, mine, 'what did I say?', [
      search('walrus remember'),
      submit(),
    ])
    expect(second.question.rootId).toBeNull()
    expect(heard(second.calls)).not.toContain('WALRUS')

    const again = await ask(w.tenantId, w.ann, mine, 'and now?', [submit()], first.question.id)
    expect(heard(again.calls)).toContain('WALRUS')
    expect(heard(again.calls)).not.toContain('what did I say?')
    expect((await thread(w.ann, mine, first.question.id)).items.map(m => Boolean(m.echo))).toEqual([
      true,
      false,
      true,
    ])
  })

  it('a message of files alone is told Echo reads text only, with no run', async () => {
    const w = await workspace()
    const mine = await open(w.ann)
    const env = createTestEnv()
    const file = { bytes: 'words', name: 'notes.txt', type: 'text/plain' }
    const uploaded = await directUpload(env, w.ann.headers, 'messaging.file', file, {
      channelId: mine,
      name: file.name,
    })
    const { id } = messageFileSchema.parse(await json(uploaded))
    const res = await call(
      w.ann,
      'POST',
      url(mine),
      { clientId: crypto.randomUUID(), body: '', fileIds: [id] },
      env
    )
    expect(res.status).toBe(201)
    const [sent] = (await page(w.ann, mine)).items
    const reply = await lastReply(w.ann, mine, sent?.id ?? '')
    expect([reply.echo?.state, reply.body]).toEqual(['failed', ECHO_SAYS.textOnly])
    expect(await startJobs(env)).toEqual([])
  })
})

describe('what asking there reaches', () => {
  it('R3, R1: a private channel answers its member, with a link, and nobody else', async () => {
    const w = await world()
    const script = [search('zeppelin password'), submit({ sourceIds: [w.fact.id] })]
    const ann = await ask(w.tenantId, w.ann, await open(w.ann), 'the password?', script)
    expect(heard(ann.calls)).toContain('SECRETFACT')
    expect(ann.reply.echo?.sources).toMatchObject([{ id: w.fact.id, channelId: w.secret }])
    for (const who of [w.cat, w.owner, w.admin]) {
      const got = await ask(w.tenantId, who, await open(who), 'the password?', script)
      expect(heard(got.calls)).not.toContain('SECRETFACT')
      expect(got.reply.echo?.sources).toEqual([])
    }
  })

  it('R2: nothing found is said plainly, with no link', async () => {
    const w = await workspace()
    const mine = await open(w.ann)
    const none = submit({ found: false, text: 'I found nothing about that.' })
    const { reply } = await ask(w.tenantId, w.ann, mine, 'anything?', [search('quokka'), none])
    expect(reply.body).toBe('I found nothing about that.')
    expect(reply.echo).toEqual({ state: 'answered', sources: [] })
  })

  it('R5: the same person asking with @echo elsewhere still gets nothing from it', async () => {
    const w = await world()
    const script = [search('zeppelin password'), submit({ sourceIds: [w.fact.id] })]
    for (const elsewhere of [w.general, w.other, w.dm]) {
      const got = await ask(w.tenantId, w.ann, elsewhere, '<@echo> the password?', script)
      expect(heard(got.calls)).not.toContain('SECRETFACT')
      expect(got.reply.echo?.sources).toEqual([])
    }
  })

  it('posts nothing to someone removed from a source’s channel before it answers', async () => {
    const w = await world()
    const mine = await open(w.ann)
    const env = createTestEnv()
    const question = await send(w.ann, mine, 'the password?', undefined, env)
    await startJobs(env)
    const script = [submit({ text: 'It is SECRETFACT', sourceIds: [w.fact.id] })]
    const calls = await finishRuns(env, w.tenantId, script, undefined, () => leave(w.secret, w.ann))
    expect(heard(calls)).toContain('SECRETFACT')
    const reply = await lastReply(w.ann, mine, question.id)
    expect([reply.echo?.state, reply.body]).toEqual(['failed', ECHO_SAYS.unreadable])
  })
})

describe('nothing in it goes anywhere else', () => {
  async function talked() {
    const w = await world()
    const mine = await open(w.ann)
    const { env, question, reply } = await ask(
      w.tenantId,
      w.ann,
      mine,
      `the quetzalcoatlus zeppelin <@${w.ben.id}>`,
      [submit({ text: 'A pterodactylus zeppelin answer' })]
    )
    return { ...w, mine, env, question, reply }
  }

  it('is indexed by nothing and listed in no search, mention or thread list', async () => {
    const w = await talked()
    expect(stubs(w.env).queue.messages.map(m => (m.body as { type: string }).type)).not.toContain(
      INDEX_THREAD_JOB
    )
    await runCron('16 * * * *', w.env, createExecutionContext(), {
      unit: MESSAGING_ID,
      tasks: ['messaging.index-due-threads'],
      tenants: [w.tenantId],
    })
    await runQueuedJobs(w.env, db, INDEX_THREAD_JOB)
    const due = await db
      .select({ due: messagingMessages.indexDueRev })
      .from(messagingMessages)
      .where(and(eq(messagingMessages.id, w.question.id)))
    expect(due).toEqual([{ due: null }])
    const { chunks } = allTables(db)
    const indexed = await db.select().from(chunks).where(eq(chunks.tenantId, w.tenantId))
    expect(JSON.stringify(indexed.map(c => c.text))).not.toMatch(/quetzalcoatlus|pterodactylus/)

    for (const q of ['quetzalcoatlus', 'pterodactylus']) {
      const found = await (await call(w.ann, 'GET', `/api/search?q=${q}`)).text()
      expect(found).not.toContain(w.question.id)
      expect(found).not.toContain(w.reply.id)
    }
    for (const path of ['/api/messaging/threads', '/api/messaging/mentions']) {
      expect(await json(await call(w.ann, 'GET', path))).toMatchObject({ items: [] })
    }
    expect(await json(await call(w.ben, 'GET', '/api/messaging/mentions'))).toMatchObject({
      items: [],
    })
  })

  it('is heard and cited by no @echo elsewhere, nor by another question there', async () => {
    const w = await talked()
    const script = [
      search('quetzalcoatlus pterodactylus zeppelin'),
      submit({ sourceIds: [w.question.id, w.reply.id] }),
    ]
    for (const [where, body] of [
      [w.general, '<@echo> what flies?'],
      [w.mine, 'what flies?'],
    ] as const) {
      const got = await ask(w.tenantId, w.ann, where, body, script)
      expect(heard(got.calls)).not.toMatch(/quetzalcoatlus|pterodactylus/)
      expect(got.reply.echo?.sources).toEqual([])
    }
  })
})

describe('R15: Clear', () => {
  it('R15: deletes everything for good, keeps the conversation and tells open tabs to start again', async () => {
    const w = await workspace()
    const mine = await open(w.ann)
    const bens = await open(w.ben)
    await send(w.ben, bens, 'Ben’s own')
    const { env, question, reply } = await ask(w.tenantId, w.ann, mine, 'hello', [submit()])
    const file = { bytes: 'words', name: 'notes.txt', type: 'text/plain' }
    const uploaded = await directUpload(env, w.ann.headers, 'messaging.file', file, {
      channelId: mine,
      name: file.name,
    })
    const { id } = messageFileSchema.parse(await json(uploaded))
    await call(
      w.ann,
      'POST',
      url(mine),
      { clientId: crypto.randomUUID(), body: 'see file', rootId: question.id, fileIds: [id] },
      env
    )
    await call(w.ann, 'PUT', url(mine, `messages/${reply.id}/reactions`), {
      emoji: '👍',
      on: true,
    })
    const before = (await page(w.ann, mine)).rev

    const clearing = createTestEnv()
    expect((await clear(w.ann, clearing)).status).toBe(204)
    expect((await page(w.ann, mine)).items).toEqual([])
    const after = await changes(w.ann, mine, before)
    expect(after).toMatchObject({ reset: true, items: [] })
    expect(after.rev).toBeGreaterThan(before)
    const { files } = allTables(db)
    expect(await db.select().from(files).where(eq(files.id, id))).toEqual([])
    expect(
      await db.select().from(messagingReactions).where(eq(messagingReactions.channelId, mine))
    ).toEqual([])
    expect(stubs(clearing).queue.messages.map(m => (m.body as { type: string }).type)).toContain(
      DELETE_FILES_JOB
    )
    const [kept] = await db
      .select({ id: messagingChannels.id })
      .from(messagingChannels)
      .where(inArray(messagingChannels.id, [mine]))
    expect(kept?.id).toBe(mine)
    expect((await page(w.ben, bens)).items.map(m => m.body)).toEqual(['Ben’s own'])

    // Written in afresh, and an ordinary ask for changes replays it again.
    await send(w.ann, mine, 'afresh')
    expect((await changes(w.ann, mine, after.rev)).reset).toBe(false)
    expect((await changes(w.ann, mine, before)).reset).toBe(true)
    // Clearing twice, and a second clear is seen too.
    const between = (await page(w.ann, mine)).rev
    await clear(w.ann)
    expect((await changes(w.ann, mine, between)).reset).toBe(true)
  })

  it('R15: an answer still being written does not come back', async () => {
    const w = await workspace()
    const mine = await open(w.ann)
    const env = createTestEnv()
    await send(w.ann, mine, 'slow one', undefined, env)
    await startJobs(env)
    await clear(w.ann, env)
    await finishRuns(env, w.tenantId)
    await runQueuedJobs(env, db, ASK_ECHO_JOB)
    const left = await db
      .select()
      .from(messagingMessages)
      .where(eq(messagingMessages.channelId, mine))
    expect(left).toEqual([])
    const nudged = createTestEnv()
    await clear(w.ann, nudged)
    expect(told(nudged, 'messaging:channels')).toEqual([w.ann.id])
  })
})
