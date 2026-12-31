/**
 * The search box over channels, people, messages and files, through `GET /api/search`, as each role. The
 * rules are asked twice: with threads indexed and an embeddings provider, and with neither, where
 * messages are found by their words alone. The index itself, and the hourly sweep that fills it, are
 * at the end.
 */
import type { SearchEverythingResponse } from '@rocketflare/kit-contracts/search'
import { documents, files } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createExecutionContext,
  createTestEnv,
  runCron,
  runQueuedJobs,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { makeJobCtx } from '@rocketflare/kit-testkit/unit'
import { INDEX_THREAD_JOB, MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import {
  channelHref,
  messageHref,
  personHref,
  SEARCH_KINDS,
  threadSource,
} from '@rocketflare/shared/search/index'
import { phoneSearchResultSchema } from '@rocketflare/shared/search/phone'
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { messagingFiles, messagingMessages } from '@/messaging/db/schema'
import { indexThread } from '@/messaging/server/search/index-thread'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const { person, workspace, channel, call, send, url } = conversation(db)
type Env = ReturnType<typeof createTestEnv>

/** A word no other test, and no generated name, has. */
const word = () => `zq${crypto.randomUUID().replaceAll('-', '').replace(/\d/g, 'x')}`

async function ask(who: Person, q: string, env: Env, kind?: keyof typeof SEARCH_KINDS) {
  const query = new URLSearchParams({ q, limit: '20', ...(kind && { kinds: SEARCH_KINDS[kind] }) })
  const res = await call(who, 'GET', `/api/search?${query}`, undefined, env)
  expect(res.status, await res.clone().text()).toBe(200)
  const answer = (await res.json()) as SearchEverythingResponse
  expect(answer.unanswered).toEqual([])
  return answer.groups.flatMap(({ kind, items }) => items.map(item => ({ kind, ...item })))
}

const hrefs = async (...asked: Parameters<typeof ask>) => (await ask(...asked)).map(hit => hit.href)

const aiOf = (env: Env) => {
  const { ai } = stubs(env)
  if (!ai) throw new Error('this env has no AI binding')
  return ai
}

/** The indexing jobs waiting, with the delay each was queued with. */
const queuedIn = (env: Env) =>
  stubs(env).queue.messages.map(({ body, options }) => ({
    rootId: (body as { payload: { rootId: string } }).payload.rootId,
    delaySeconds: (options as { delaySeconds?: number } | undefined)?.delaySeconds ?? 0,
  }))

/** Run the jobs that sending queued, and say how each ended. */
const index = async (env: Env) =>
  (await runQueuedJobs(env, db, INDEX_THREAD_JOB)).map(job => job.outcome)

const dueIn = (tenantId: string) =>
  db
    .select({ id: messagingMessages.id })
    .from(messagingMessages)
    .where(
      and(
        eq(messagingMessages.tenantId, tenantId),
        isNull(messagingMessages.rootId),
        isNotNull(messagingMessages.indexDueRev)
      )
    )

const threadDocs = (tenantId: string) =>
  db
    .select()
    .from(documents)
    .where(and(eq(documents.tenantId, tenantId), eq(documents.domain, MESSAGING_ID)))

/** A file attached to a message, as an upload and a send leave it. */
async function attach(
  who: Person,
  tenantId: string,
  channelId: string,
  messageId: string,
  name: string
) {
  const [file] = await db
    .insert(files)
    .values({
      tenantId,
      ownerUserId: who.id,
      scope: 'messaging.message-file',
      key: `tenants/${tenantId}/messaging/${crypto.randomUUID()}`,
      // The kit keeps a name in ASCII; Echo's own row has it as it was given.
      filename: 'file',
      contentType: 'text/plain',
      sizeBytes: 1,
    })
    .returning()
  await db
    .insert(messagingFiles)
    .values({ tenantId, channelId, messageId, fileId: file?.id ?? '', name })
}

describe.each([
  { how: 'indexed, by words and meaning', settings: {} },
  { how: 'with no embeddings provider, by words', settings: { AI: undefined } },
])('$how', ({ settings }) => {
  const newEnv = () => createTestEnv(settings)

  it('R2: finds a channel, a person, a message and a file, and opens a message at itself', async () => {
    const env = newEnv()
    const { tenantId, ann, ben } = await workspace()
    const q = word()
    const channelId = await channel(tenantId, 'public', [ann])
    await db.execute(sql`update messaging_channels set name = ${`x-${q}`} where id = ${channelId}`)
    await db.execute(sql`update users set name = ${`Zed ${q}`} where id = ${ann.id}`)
    const first = await send(ann, channelId, 'about lunch', undefined, env)
    const reply = await send(ann, channelId, `the ${q} is ready`, first.id, env)
    const other = await send(ann, channelId, 'something else', undefined, env)
    await attach(ann, tenantId, channelId, other.id, `${q}.pdf`)
    await index(env)

    expect(await hrefs(ben, q, env, 'channel')).toEqual([channelHref(channelId)])
    expect(await hrefs(ben, `#x-${q}`, env, 'channel')).toEqual([channelHref(channelId)])
    expect(await hrefs(ben, q, env, 'person')).toEqual([personHref(ann.id)])
    expect((await ask(ben, q, env, 'file'))[0]).toMatchObject({
      title: `${q}.pdf`,
      href: messageHref(other),
    })
    const accented = `résumé ${q} détaillé.pdf`
    await attach(ann, tenantId, channelId, first.id, accented)
    // Typed composed or as separate accents, in either case.
    const fromMac = await send(ann, channelId, 'and this', undefined, env)
    await attach(ann, tenantId, channelId, fromMac.id, `Zoë ${q}.txt`.normalize('NFD'))
    for (const typed of [`Résumé ${q}`, `résumé ${q}`.normalize('NFD')])
      expect(await ask(ben, typed, env, 'file'), typed).toMatchObject([
        { title: accented, href: messageHref(first) },
      ])
    expect(await hrefs(ben, `zoë ${q}`, env, 'file')).toEqual([messageHref(fromMac)])
    const [message] = await ask(ben, q, env, 'message')
    expect(message).toMatchObject({ href: messageHref(reply), id: reply.id })
    expect(message?.detail).toBe(`the ${q} is ready`)
    // All four at once.
    expect(new Set((await ask(ben, q, env)).map(hit => hit.kind))).toEqual(
      new Set(Object.values(SEARCH_KINDS))
    )
  })

  it('R2: finds a message by the name of someone it mentions', async () => {
    const env = newEnv()
    const { tenantId, ann, ben, cat } = await workspace()
    const q = word()
    await db.execute(sql`update users set name = ${q} where id = ${ben.id}`)
    const channelId = await channel(tenantId, 'public', [ann, ben])
    const sent = await send(ann, channelId, `<@${ben.id}> can you look`, undefined, env)
    await index(env)
    const [hit] = await ask(cat, q, env, 'message')
    expect(hit).toMatchObject({ href: messageHref(sent), detail: `@${q} can you look` })
  })

  it('finds a formatted message by its words, and shows it without its marks', async () => {
    const env = newEnv()
    const { tenantId, ann, cat } = await workspace()
    const q = word()
    const channelId = await channel(tenantId, 'public', [ann])
    const sent = await send(ann, channelId, `*${q}* is _due_ on a_b \\*soon\\*`, undefined, env)
    await index(env)
    const [hit] = await ask(cat, q, env, 'message')
    expect(hit).toMatchObject({ href: messageHref(sent), detail: `${q} is due on a_b *soon*` })
  })

  it.each([
    'R3: a member, or another workspace, finds nothing of a private channel they are not in',
    'R5: an owner, admin or platform admin finds nothing of a private channel they are not in',
  ])('%s', async rule => {
    const env = newEnv()
    const { tenantId, owner, admin, ann, ben, cat } = await workspace()
    const elsewhere = await workspace()
    // A platform admin visiting. With no role at all the kit opens no workspace to them.
    const visitor = await person(tenantId, 'support', true)
    const q = word()
    await db.execute(sql`update users set name = ${`Ben ${q}`} where id = ${ben.id}`)
    const secret = await channel(tenantId, 'private', [ann, ben])
    await db.execute(sql`update messaging_channels set name = ${`x-${q}`} where id = ${secret}`)
    const direct = await channel(tenantId, 'dm', [ann, ben])
    for (const id of [secret, direct]) {
      const sent = await send(ann, id, `the ${q} plan`, undefined, env)
      await attach(ann, tenantId, id, sent.id, `${q}.pdf`)
    }
    const outsiders = rule.startsWith('R3') ? [cat, elsewhere.owner] : [owner, admin, visitor]
    const check = async () => {
      for (const who of outsiders) {
        const found = await ask(who, q, env)
        // Ben is a colleague; that he is in either is nobody's to know.
        const colleague = [owner, admin, cat].includes(who)
        expect(found.filter(hit => hit.title.includes(q)).map(hit => hit.href)).toEqual(
          colleague ? [personHref(ben.id)] : []
        )
        expect(JSON.stringify(found)).not.toContain(secret)
        expect(JSON.stringify(found)).not.toContain(direct)
      }
      const mine = await ask(ann, q, env)
      expect(mine.map(hit => hit.kind).sort()).toEqual(
        ['channel', 'channel', 'file', 'file', 'message', 'message', 'person']
          .map(kind => SEARCH_KINDS[kind as keyof typeof SEARCH_KINDS])
          .sort()
      )
      expect(await ask(ann, q, env, 'message')).toHaveLength(2)
    }
    await check()
    await index(env)
    await check()
  })

  it('R4: someone removed from a private channel no longer finds its messages', async () => {
    const env = newEnv()
    const { tenantId, ann, ben } = await workspace()
    const q = word()
    const secret = await channel(tenantId, 'private', [ann, ben], ann)
    const sent = await send(ann, secret, `the ${q} plan`, undefined, env)
    await index(env)
    expect(await hrefs(ben, q, env, 'message')).toEqual([messageHref(sent)])
    const gone = await call(ann, 'DELETE', url(secret, `members/${ben.id}`))
    expect(gone.status).toBeLessThan(300)
    expect(await hrefs(ben, q, env)).toEqual([])
    expect(await hrefs(ann, q, env, 'message')).toEqual([messageHref(sent)])
  })

  it('R8: a deleted message is gone at once, and its thread still answers', async () => {
    const env = newEnv()
    const { tenantId, ann, ben } = await workspace()
    const q = word()
    const kept = word()
    const channelId = await channel(tenantId, 'public', [ann, ben])
    const root = await send(ann, channelId, `the ${q} plan`, undefined, env)
    const reply = await send(ann, channelId, `${kept} instead`, root.id, env)
    await attach(ann, tenantId, channelId, root.id, `${q}.pdf`)
    await index(env)
    expect(new Set(await hrefs(ben, q, env))).toEqual(new Set([messageHref(root)]))
    await call(ann, 'DELETE', url(channelId, `messages/${root.id}`), undefined, env)

    const none = async () => {
      expect(JSON.stringify(await ask(ben, q, env))).not.toContain(q)
      expect(await hrefs(ben, kept, env, 'message')).toEqual([messageHref(reply)])
    }
    await none()
    await index(env)
    await none()
    for (const doc of await threadDocs(tenantId)) expect(doc.content).not.toContain(q)
    // With nothing left there is no document.
    await call(ann, 'DELETE', url(channelId, `messages/${reply.id}`), undefined, env)
    await index(env)
    expect(await threadDocs(tenantId)).toEqual([])
  })

  it('finds an edited message by its new words only', async () => {
    const env = newEnv()
    const { tenantId, ann, ben } = await workspace()
    const [before, after] = [word(), word()]
    const channelId = await channel(tenantId, 'public', [ann])
    const sent = await send(ann, channelId, before, undefined, env)
    await index(env)
    await call(ann, 'PATCH', url(channelId, `messages/${sent.id}`), { body: after }, env)
    for (const step of ['at once', 'indexed']) {
      expect(await hrefs(ben, after, env, 'message'), step).toEqual([messageHref(sent)])
      expect(JSON.stringify(await ask(ben, before, env)), step).not.toContain(before)
      await index(env)
    }
  })

  it('treats % and _ as text, and answers a query of symbols', async () => {
    const env = newEnv()
    const { tenantId, ann, ben } = await workspace()
    await send(ann, await channel(tenantId, 'public', [ann]), 'hello', undefined, env)
    for (const q of ['%', '_', '#', '@', `'`, '&|!()', '<@channel>']) {
      const named = (await ask(ben, q, env)).filter(hit => hit.kind === SEARCH_KINDS.channel)
      expect(named, q).toEqual([])
    }
  })
})

describe('the index', () => {
  /** Threads as Stage 2 left them: never marked by a send, due by the column's default. */
  async function oldThreads(tenantId: string, channelId: string, author: Person, texts: string[]) {
    const made = await db
      .insert(messagingMessages)
      .values(
        texts.map((body, i) => ({
          tenantId,
          channelId,
          authorUserId: author.id,
          clientId: crypto.randomUUID(),
          seq: i + 1,
          rev: i + 1,
          body,
        }))
      )
      .returning()
    return made
  }

  const sweep = (env: Env, tenantId: string) =>
    runCron('16 * * * *', env, createExecutionContext(), {
      unit: MESSAGING_ID,
      tasks: ['messaging.index-due-threads'],
      tenants: [tenantId],
    })

  it('R6: messages from before this stage are found, before and after one sweep indexes them all', async () => {
    const env = createTestEnv()
    const { tenantId, ann, ben } = await workspace()
    const channelId = await channel(tenantId, 'public', [ann])
    const q = word()
    // More than one page of the sweep.
    const old = await oldThreads(
      tenantId,
      channelId,
      ann,
      Array.from({ length: 510 }, (_, i) => (i === 300 ? `the ${q} plan` : `old news ${i}`))
    )
    const wanted = old.find(message => message.body.includes(q))
    if (!wanted) throw new Error('not inserted')
    expect(await hrefs(ben, q, env, 'message')).toEqual([messageHref(wanted)])

    expect(await sweep(env, tenantId)).toMatchObject([{ status: 'ok' }])
    const queued = queuedIn(env)
    expect(new Set(queued.map(job => job.rootId))).toEqual(new Set(old.map(message => message.id)))
    // Later ones are delayed, so the backlog is spread out.
    expect(queued.at(-1)?.delaySeconds).toBeGreaterThan(0)
    await index(env)
    expect(await dueIn(tenantId)).toEqual([])
    expect(await threadDocs(tenantId)).toHaveLength(old.length)
    expect((await hrefs(ben, q, env, 'message'))[0]).toBe(messageHref(wanted))

    stubs(env).queue.messages.length = 0
    await sweep(env, tenantId)
    expect(stubs(env).queue.messages).toEqual([])
  }, 60_000)

  it('the sweep queues nothing when there is no embeddings provider', async () => {
    const env = createTestEnv({ AI: undefined })
    const { tenantId, ann } = await workspace()
    await oldThreads(tenantId, await channel(tenantId, 'public', [ann]), ann, ['one', 'two'])
    expect(await sweep(env, tenantId)).toMatchObject([{ status: 'ok' }])
    expect(stubs(env).queue.messages).toEqual([])
    expect(await dueIn(tenantId)).toHaveLength(2)
  })

  it('a thread is one document: shared as its channel is, with no owner and no private name', async () => {
    const env = createTestEnv()
    const { tenantId, ann, ben } = await workspace()
    for (const kind of ['public', 'private', 'dm'] as const) {
      const channelId = await channel(tenantId, kind, [ann, ben])
      const root = await send(ann, channelId, 'one', undefined, env)
      await send(ben, channelId, 'two', root.id, env)
      expect(stubs(env).queue.messages.at(-1)?.body).toMatchObject({
        type: INDEX_THREAD_JOB,
        payload: { channelId, rootId: root.id },
      })
      await index(env)
      const docs = (await threadDocs(tenantId)).filter(d => d.source === threadSource(channelId))
      expect(docs).toHaveLength(1)
      expect(docs[0]).toMatchObject({
        externalId: root.id,
        content: 'one\n\ntwo',
        ownerUserId: null,
        visibility: kind === 'public' ? 'tenant' : 'groups',
      })
      if (kind !== 'public') expect(docs[0]?.title).toMatch(/^(Private channel|Direct message)$/)
    }
  })

  it('embeds a text once, however often its job runs', async () => {
    const env = createTestEnv()
    const { tenantId, ann } = await workspace()
    const channelId = await channel(tenantId, 'public', [ann])
    const root = await send(ann, channelId, 'only once', undefined, env)
    await index(env)
    const embedded = aiOf(env).runs.length
    expect(embedded).toBe(1)
    const again = () =>
      indexThread(makeJobCtx({ db, env }), tenantId, { channelId, rootId: root.id })
    expect(await again()).toBe('current')
    await db
      .update(messagingMessages)
      .set({ indexDueRev: 0 })
      .where(eq(messagingMessages.id, root.id))
    expect(await again()).toBe('indexed')
    expect(aiOf(env).runs).toHaveLength(embedded)
    expect(await dueIn(tenantId)).toEqual([])
  })

  it('holds no transaction while the model embeds, and embeds again what changed meanwhile', async () => {
    const env = createTestEnv()
    const { tenantId, ann } = await workspace()
    const channelId = await channel(tenantId, 'public', [ann])
    const root = await send(ann, channelId, 'first', undefined, env)
    const ai = aiOf(env)
    const answer = ai.respond
    const turnsFree: unknown[] = []
    ai.respond = async (model, inputs) => {
      // Free only while no run has its transaction open.
      const [turn] = await db
        .select({ free: sql<boolean>`pg_try_advisory_xact_lock(hashtextextended(${root.id}, 0))` })
        .from(messagingMessages)
        .where(eq(messagingMessages.id, root.id))
      turnsFree.push(turn?.free)
      if (turnsFree.length === 1) await send(ann, channelId, 'second', root.id, env)
      return answer(model, inputs)
    }
    const thread = { channelId, rootId: root.id }
    expect(await indexThread(makeJobCtx({ db, env }), tenantId, thread)).toBe('indexed')
    expect(turnsFree).toEqual([true, true])
    expect(await threadDocs(tenantId)).toMatchObject([
      { content: 'first\n\nsecond', status: 'indexed', chunkCount: 1 },
    ])
    expect(await dueIn(tenantId)).toEqual([])
  })

  it('a slow run never leaves old text behind a newer change', async () => {
    const env = createTestEnv()
    const { tenantId, ann } = await workspace()
    const channelId = await channel(tenantId, 'public', [ann])
    const root = await send(ann, channelId, 'first', undefined, env)
    const ctx = makeJobCtx({ db, env })
    const thread = { channelId, rootId: root.id }
    // The first run is embedding when the reply arrives, with a run of its own.
    const ai = aiOf(env)
    const answer = ai.respond
    let second: Promise<unknown> | undefined
    ai.respond = async (model, inputs) => {
      if (!second) {
        await send(ann, channelId, 'second', root.id, env)
        second = indexThread(ctx, tenantId, thread)
        await new Promise(resolve => setTimeout(resolve, 200))
      }
      return answer(model, inputs)
    }
    await indexThread(ctx, tenantId, thread)
    await second
    expect(await threadDocs(tenantId)).toMatchObject([{ content: 'first\n\nsecond' }])
    expect(await dueIn(tenantId)).toEqual([])
  })

  it('R8: while embedding fails, the old text does not stay in the index', async () => {
    const env = createTestEnv()
    const { tenantId, ann, ben } = await workspace()
    const q = word()
    const channelId = await channel(tenantId, 'public', [ann])
    const root = await send(ann, channelId, q, undefined, env)
    const reply = await send(ann, channelId, `${q} kept`, root.id, env)
    await index(env)
    await call(ann, 'DELETE', url(channelId, `messages/${root.id}`), undefined, env)
    const down = createTestEnv()
    aiOf(down).respond = () => {
      throw new Error('outage')
    }
    await expect(
      indexThread(makeJobCtx({ db, env: down }), tenantId, { channelId, rootId: root.id })
    ).rejects.toThrow()
    expect(await threadDocs(tenantId)).toEqual([])
    expect(await dueIn(tenantId)).toHaveLength(1)
    expect(await hrefs(ben, q, env, 'message')).toEqual([messageHref(reply)])
  })

  it('finds a related message that lacks the word, and no unrelated one', async () => {
    const env = createTestEnv()
    const { tenantId, ann, ben } = await workspace()
    const channelId = await channel(tenantId, 'public', [ann])
    const root = await send(ann, channelId, 'ok', undefined, env)
    const reply = await send(ann, channelId, `<@${ben.id}> the invoice was settled`, root.id, env)
    for (let i = 0; i < 6; i++) await send(ann, channelId, `filler line ${i}`, undefined, env)
    await index(env)
    // The reranker reads the query beside each passage: only the invoice is about it.
    const ai = aiOf(env)
    const answer = ai.respond
    ai.respond = (model, inputs) =>
      Array.isArray(inputs.contexts)
        ? {
            response: (inputs.contexts as { text: string }[]).map(({ text }, id) => ({
              id,
              score: text.includes('invoice') ? 0.9 : 0.04,
            })),
          }
        : answer(model, inputs)
    const found = await ask(ben, 'payment', env, 'message')
    expect(found.map(hit => hit.href)).toEqual([messageHref(reply)])

    // A reranker that fails leaves nothing to judge by, so nothing is shown on a guess.
    ai.respond = (model, inputs) => {
      if (Array.isArray(inputs.contexts)) throw new Error('outage')
      return answer(model, inputs)
    }
    expect(await ask(ben, 'payment', env, 'message')).toEqual([])
    expect(await hrefs(ben, 'invoice', env, 'message')).toEqual([messageHref(reply)])
  })

  it('a busy thread does not push out the channels, people and files that match', async () => {
    const env = createTestEnv()
    const { tenantId, ann, ben } = await workspace()
    const q = word()
    await db.execute(sql`update users set name = ${`Zed ${q}`} where id = ${ann.id}`)
    const busy = await channel(tenantId, 'public', [ann])
    const other = await channel(tenantId, 'public', [ann])
    await db.execute(sql`update messaging_channels set name = ${`x-${q}`} where id = ${other}`)
    const root = await send(ann, busy, q, undefined, env)
    for (let i = 0; i < 30; i++) await send(ann, busy, `${q} ${q} ${i}`, root.id, env)
    const shared = await send(ann, other, 'here it is', undefined, env)
    await attach(ann, tenantId, other, shared.id, `notes ${q}.pdf`)
    await index(env)
    expect(new Set((await ask(ben, q, env)).map(hit => hit.kind))).toEqual(
      new Set(Object.values(SEARCH_KINDS))
    )
    // On the phone, where it is one list, the best of each comes first.
    const query = new URLSearchParams({ q, limit: '30' })
    const res = await call(ben, 'GET', `/api/global-search?${query}`, undefined, env)
    const { items } = phoneSearchResultSchema.parse(await res.json())
    expect(new Set(items.slice(0, 4).map(hit => hit.kind))).toEqual(
      new Set(Object.values(SEARCH_KINDS))
    )
    expect(new Set(items.map(hit => hit.href)).size).toBe(items.length)
  })

  it('leaves threads out of the documents found, and shows an admin each person once', async () => {
    const env = createTestEnv()
    const { tenantId, admin, ann } = await workspace()
    const q = word()
    await db.execute(sql`update users set name = ${q} where id = ${ann.id}`)
    const channelId = await channel(tenantId, 'public', [ann])
    for (let i = 0; i < 25; i++) await send(ann, channelId, `${q} ${i}`, undefined, env)
    await index(env)
    // An ordinary document, which 25 closer threads would crowd out of a list of 20.
    const { ingestDocument } = await import('@rocketflare/kit-sdk/knowledge')
    const { documentId } = await ingestDocument(makeJobCtx({ db, env }), {
      tenantId,
      userId: null,
      source: 'example:note',
      externalId: q,
      title: 'Handbook',
      text: `${'A long page about other things. '.repeat(20)} ${q}`,
    })
    const found = await ask(admin, q, env)
    expect(found.filter(hit => hit.kind === 'document').map(hit => hit.id)).toEqual([documentId])
    expect(found.filter(hit => hit.id === ann.id)).toHaveLength(1)
  })
})
