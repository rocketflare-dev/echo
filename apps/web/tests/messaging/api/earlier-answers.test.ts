/**
 * A question answered before (`@rocketflare/shared/answered-before`): which messages are looked into, the steps and their
 * limits, where an answer may come from, and who is shown it. Clef is a fake here: how well it judges is measured by
 * apps/evals/scripts/chat-signals.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import { tenants, tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { scriptDecisions } from '@rocketflare/kit-testkit/fixtures/ai'
import { setTestFeature } from '@rocketflare/kit-testkit/fixtures/auth'
import {
  seedDocument,
  seedEntity,
  seedFact,
} from '@rocketflare/kit-testkit/fixtures/knowledge-facts'
import {
  createTestEnv,
  json,
  runQueuedJobs,
  scriptPlatformChat,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { makeJobCtx, makeRequestCtx } from '@rocketflare/kit-testkit/unit'
import {
  ANSWERED_BEFORE,
  EARLIER_ANSWER_JOB,
  LOOKING_EMOJI,
} from '@rocketflare/shared/answered-before/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { INDEX_THREAD_JOB, messagingChangesEntity } from '@rocketflare/shared/messaging/index'
import { chatFactsSource } from '@rocketflare/shared/pause-reading/index'
import type { AnswerSureness } from '@rocketflare/shared/signals-reading/index'
import { and, eq, sql } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import {
  messagingBlocks,
  messagingChannels,
  messagingDecisions,
  messagingEarlierAnswers,
  messagingFactStretches,
  messagingMessages,
  messagingNoticing,
  messagingOwnNoticing,
} from '@/messaging/db/schema'
import * as decided from '@/messaging/server/earlier-answers/decisions'
import { handleEarlierAnswer } from '@/messaging/server/earlier-answers/job'
import { type JustSent, queueFirstLook } from '@/messaging/server/earlier-answers/queue'
import { bestOf, firstOf } from '@/messaging/server/earlier-answers/steps'
import { readQuestion } from '@/messaging/server/echo/thread'
import { conversation, type Person, told } from './conversation'

const db = setupTestDatabase()
const { workspace, person, channel, join, send, call, url, thread, page, changes, threads } =
  conversation(db)

type Env = ReturnType<typeof createTestEnv>
interface Asked {
  model: string
  state: Record<string, unknown>
  step: string
  options: Record<string, string>
}

const QUESTION = 'does anybody know the refund period?'
const ANSWER = 'the refund period is 30 days from the invoice date'

/** A Clef that says these numbers. The line it chooses is the first that holds `choose`. */
function fakeClef(env: Env) {
  const { ai } = stubs(env)
  if (!ai) throw new Error('this env has no AI binding')
  const says = {
    wants: 0.9,
    some: 0.9,
    sure: 0.9,
    denies: 0,
    agrees: 0,
    faithful: 0.9,
    choose: ANSWER,
    /** Something that happens while this step is being thought about. */
    during: async (_step: string) => {},
  }
  const asked: Asked[] = []
  const others = ai.respond
  ai.respond = async (model, inputs) => {
    const questions = inputs.questions as Record<string, { criteria: Record<string, string> }>
    const [step, question] = Object.entries(questions ?? {})[0] ?? []
    if (!step || !question) return others(model, inputs)
    asked.push({ model, state: inputs.state as never, step, options: question.criteria })
    await says.during(step)
    const usage = { input_tokens: 10, output_tokens: 0 }
    if (step === 'says')
      return {
        answers: {
          says: { type: 'choice', choice: 'same', probabilities: { same: says.faithful } },
        },
        usage,
      }
    if (step === 'verdict') {
      const probabilities = { yes: says.agrees, no: says.denies }
      return { answers: { verdict: { type: 'choice', choice: 'yes', probabilities } }, usage }
    }
    if (step !== 'line')
      return {
        answers: Object.fromEntries(
          Object.keys(questions).map(key => [key, { type: 'noul', noul: says[key as 'wants'] }])
        ),
        usage,
      }
    const keys = Object.keys(question.criteria)
    const best = keys.find(
      key => key !== 'none' && question.criteria[key]?.split('": ').at(-1)?.includes(says.choose)
    )
    const some = best ? says.some : 0
    const probabilities = Object.fromEntries(
      keys.map(key => [key, key === 'none' ? 1 - some : key === best ? some : 0])
    )
    return { answers: { line: { type: 'choice', choice: best ?? 'none', probabilities } }, usage }
  }
  return { says, asked }
}

async function world(settings: Parameters<typeof createTestEnv>[0] = {}) {
  const w = await workspace()
  // The look for a decision in the same message has tests of its own (`noticed-decisions.test.ts`).
  await db.insert(messagingNoticing).values({ tenantId: w.tenantId, decisions: false })
  const env = createTestEnv(settings)
  const { says, asked } = stubs(env).ai ? fakeClef(env) : { says: undefined, asked: [] as Asked[] }
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben, w.owner], w.ann)
  const support = await channel(w.tenantId, 'public', [w.ben, w.cat, w.ann], w.ben)
  /** Said and in the index. */
  const said = async (who: Person, body: string, channelId = support, rootId?: string) => {
    const message = await send(who, channelId, body, rootId, env)
    await runQueuedJobs(env, db, INDEX_THREAD_JOB)
    return message
  }
  /** As the send's job would, once it is due. */
  const look = async (messageId: string, channelId = open) => {
    stubs(env).ai?.clear()
    asked.length = 0
    stubs(env).queue.clear()
    stubs(env).queue.messages.push({
      body: {
        id: crypto.randomUUID(),
        enqueuedAt: new Date().toISOString(),
        type: EARLIER_ANSWER_JOB,
        payload: { channelId, messageId },
      },
    } as never)
    const [job] = await runQueuedJobs(env, db, EARLIER_ANSWER_JOB)
    expect(job?.outcome).toBe('ack')
    return asked.map(one => one.step)
  }
  const ask = async (who = w.ann, body = QUESTION) => {
    const message = await send(who, open, body, undefined, env)
    await look(message.id)
    return message
  }
  /** Echo's replies in the thread of the question, as this person reads them. */
  const seen = async (who: Person, questionId: string) =>
    (await thread(who, open, questionId)).items.filter(one => one.echo && !one.deletedAt)
  /** What Echo has put on the question, and how many replies it has. */
  const onQuestion = async (who: Person, questionId: string) => {
    const found = (await page(who, open)).items.find(one => one.id === questionId)
    return { reactions: found?.reactions ?? [], replies: found?.thread?.replyCount ?? 0 }
  }
  const judge = (who: Person, messageId: string, verdict: string) =>
    call(who, 'PUT', `/api/messaging/earlier-answers/${messageId}`, { verdict }, env)
  const kept = () =>
    db
      .select()
      .from(messagingEarlierAnswers)
      .where(eq(messagingEarlierAnswers.tenantId, w.tenantId))
  const turnOff = async (whose: 'workspace' | 'own') => {
    if (whose === 'workspace')
      await db
        .update(messagingNoticing)
        .set({ earlierAnswers: false })
        .where(eq(messagingNoticing.tenantId, w.tenantId))
    else
      await db
        .insert(messagingOwnNoticing)
        .values({ tenantId: w.tenantId, userId: w.ann.id, home: true, earlierAnswers: false })
  }
  return {
    ...w,
    env,
    says: says as NonNullable<typeof says>,
    asked,
    open,
    support,
    said,
    look,
    ask,
    seen,
    onQuestion,
    judge,
    kept,
    turnOff,
  }
}
type W = Awaited<ReturnType<typeof world>>

/** Ben answered Cat's question in another channel, and Ann asks it again. */
async function answered(settings?: Parameters<typeof createTestEnv>[0]) {
  const w = await world(settings)
  const first = await w.said(w.cat, 'how long is the refund period?')
  const answer = await w.said(w.ben, ANSWER, w.support, first.id)
  return { ...w, first, answer }
}

describe('where a guest is', () => {
  const guestIn = async (w: W, channelId: string) => {
    const gus = await person(w.tenantId, 'member')
    await db
      .update(tenantUsers)
      .set({ role: GUEST_ROLE as 'member' })
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, gus.id)))
    await join(w.tenantId, channelId, gus)
    return gus
  }

  it('R1: a question asked beside one is answered from no other channel', async () => {
    const w = await answered()
    await guestIn(w, w.open)
    const question = await w.ask()
    expect(await w.seen(w.ann, question.id)).toEqual([])
    expect(await w.kept()).toEqual([])
  })

  it('R1: one who joins while Echo looks is told nothing of it', async () => {
    const w = await answered()
    let joined = false
    w.says.during = async step => {
      if (step !== 'line' || joined) return
      joined = true
      await guestIn(w, w.open)
    }
    const question = await w.ask()
    expect(joined).toBe(true)
    expect(await w.seen(w.ann, question.id)).toEqual([])
    expect(await w.kept()).toEqual([])
  })

  it('R2: nobody is answered with a guest’s words', async () => {
    const w = await world()
    const gus = await guestIn(w, w.support)
    const first = await w.said(w.cat, 'how long is the refund period?')
    await w.said(gus, ANSWER, w.support, first.id)
    const question = await w.ask()
    expect(await w.seen(w.ann, question.id)).toEqual([])
    await w.said(w.ben, ANSWER, w.support, first.id)
    const again = await w.ask()
    expect(await w.seen(w.ann, again.id)).toHaveLength(1)
  })
})

describe('which messages are looked into', () => {
  const sent: JustSent = {
    channel: { id: crypto.randomUUID(), kind: 'public' },
    id: crypto.randomUUID(),
    rootId: null,
    body: QUESTION,
    asked: false,
    fromApp: false,
  }
  async function queued(change: Partial<JustSent>, as: object = {}) {
    const env = createTestEnv()
    const w = await workspace()
    const ctx = makeRequestCtx({ db, env, tenantId: w.tenantId, userId: w.ann.id })
    const waiting: (() => Promise<unknown>)[] = []
    const jobs: unknown[] = []
    queueFirstLook(
      {
        ...ctx,
        defer: (run: () => Promise<unknown>) => void waiting.push(run),
        enqueue: async (...job: unknown[]) => void jobs.push(job),
        ...as,
      } as never,
      { ...sent, ...change }
    )
    // The sender has their answer before anything is queued.
    expect(jobs).toHaveLength(0)
    for (const run of waiting) await run()
    return jobs
  }
  const session = { kind: 'person', via: 'session' }

  it('R6: a new message by a person in a public channel, at once', async () => {
    expect(await queued({}, { actor: session })).toEqual([
      [{ type: EARLIER_ANSWER_JOB, payload: { channelId: sent.channel.id, messageId: sent.id } }],
    ])
  })

  it.each<[string, Partial<JustSent>]>([
    ['in a private channel', { channel: { ...sent.channel, kind: 'private' } }],
    ['in a direct message', { channel: { ...sent.channel, kind: 'dm' } }],
    ['with only files', { body: ' ' }],
    ['that is an ok', { body: 'ok' }],
  ])('R6: never one %s', async (_, change) => {
    expect(await queued(change, { actor: session })).toEqual([])
    expect(await queued({ ...change, rootId: crypto.randomUUID() }, { actor: session })).toEqual([])
  })

  it.each<[string, Partial<JustSent>, object?]>([
    ['that is a reply', { rootId: crypto.randomUUID() }],
    ['that asks Echo', { asked: true }],
    ['from a connected app', { fromApp: true }],
    ['by a guest', {}, { role: GUEST_ROLE }],
    ['by an API key', {}, { actor: { kind: 'person', via: 'apiKey' } }],
  ])('R6: for a decision alone, one %s', async (_, change, as = {}) => {
    expect(await queued(change, { actor: session, ...as })).toEqual([
      [
        {
          type: EARLIER_ANSWER_JOB,
          payload: { channelId: sent.channel.id, messageId: sent.id, decisionOnly: true },
        },
      ],
    ])
  })
})

describe('a real send', () => {
  const looked = (env: Env) =>
    stubs(env).queue.messages.flatMap(({ body }) => {
      const job = body as { type: string; payload: unknown }
      return job.type === EARLIER_ANSWER_JOB ? [job.payload] : []
    })

  it('R6: queues the look for a message in a public channel, and for a reply to it a look for a decision alone', async () => {
    const w = await world()
    stubs(w.env).queue.clear()
    const { id } = await send(w.ann, w.open, QUESTION, undefined, w.env)
    expect(looked(w.env)).toEqual([{ channelId: w.open, messageId: id }])
    const reply = await send(w.ben, w.open, 'let me look', id, w.env)
    expect(looked(w.env).slice(1)).toEqual([
      { channelId: w.open, messageId: reply.id, decisionOnly: true },
    ])
  })

  it('R6: queues none for a private channel', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    stubs(w.env).queue.clear()
    await send(w.ann, closed, QUESTION, undefined, w.env)
    expect(looked(w.env)).toEqual([])
  })
})

describe('what is asked before a model is', () => {
  const setMessage = (id: string, change: Partial<typeof messagingMessages.$inferInsert>) =>
    db.update(messagingMessages).set(change).where(eq(messagingMessages.id, id))
  const membership = (w: W) =>
    and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, w.ann.id))

  it.each<[string, (w: W, id: string) => Promise<unknown>]>([
    ['has a reply', (w, id) => send(w.ben, w.open, 'yes, 30', id, w.env)],
    ['was deleted', (w, id) => call(w.ann, 'DELETE', url(w.open, `messages/${id}`))],
    [
      'is in a channel made private',
      w =>
        db
          .update(messagingChannels)
          .set({ kind: 'private' })
          .where(eq(messagingChannels.id, w.open)),
    ],
    [
      'is by one made a guest',
      w => db.update(tenantUsers).set({ role: GUEST_ROLE }).where(membership(w)),
    ],
    ['is by one who left the workspace', w => db.delete(tenantUsers).where(membership(w))],
    [
      'is in a suspended workspace',
      w => db.update(tenants).set({ status: 'suspended' }).where(eq(tenants.id, w.tenantId)),
    ],
    ['has lost its words', (_, id) => setMessage(id, { body: '' })],
    ['is where the workspace has it off', w => w.turnOff('workspace')],
    ['is by a person who has it off', w => w.turnOff('own')],
    [
      'is where Ask Echo is off',
      w =>
        db
          .insert(allTables(db).domainSettings)
          .values({ tenantId: w.tenantId, domain: 'ask-echo', enabled: false }),
    ],
  ])('R6: no model is called where the question %s', async (_, change) => {
    const w = await answered()
    const question = await send(w.ann, w.open, QUESTION, undefined, w.env)
    await change(w, question.id)
    await w.look(question.id)
    expect(stubs(w.env).ai?.runs).toEqual([])
    expect(await w.kept()).toEqual([])
  })

  it('R6: no model is called for a reply, nor for a channel that is not there', async () => {
    const w = await answered()
    await w.look(w.answer.id, w.support)
    await w.look(w.answer.id, crypto.randomUUID())
    expect(stubs(w.env).ai?.runs).toEqual([])
  })

  it('R6: no model is called once the workspace has spent its day’s cap', async () => {
    const w = await answered({ KNOWLEDGE_TENANT_DAILY_COST_USD: '0.000001' })
    await w.ask(w.owner)
    await w.ask()
    expect(stubs(w.env).ai?.runs).toEqual([])
  })

  it.each([
    { how: 'another engine is chosen', settings: { PLATFORM_DECISIONS_ENGINE: 'chat' } },
    { how: 'there is no Workers AI', settings: { AI: undefined } },
  ])('R4: nothing else is asked where $how', async ({ settings }) => {
    const w = await answered(settings as never)
    await w.ask()
    expect(stubs(w.env).ai?.runs ?? []).toEqual([])
    expect(await w.kept()).toEqual([])
  })

  it('R6: as many a day for one person as the workspace says, and the next day again', async () => {
    const w = await answered()
    const most = 2
    await db
      .update(messagingNoticing)
      .set({ answersADay: most })
      .where(eq(messagingNoticing.tenantId, w.tenantId))
    for (let n = 0; n < most; n++) await w.ask()
    expect(await w.kept()).toHaveLength(most)
    const passedOver = await w.ask()
    expect(stubs(w.env).ai?.runs).toEqual([])
    // Another person has as many of their own.
    await w.ask(w.owner)
    expect(await w.kept()).toHaveLength(most + 1)
    await db
      .update(messagingEarlierAnswers)
      .set({ createdAt: sql`now() - interval '25 hours'` })
      .where(eq(messagingEarlierAnswers.userId, w.ann.id))
    await w.look(passedOver.id)
    expect(await w.kept()).toHaveLength(most + 2)
  })
})

describe('the steps', () => {
  it('R4: a small check, the choice, a second look, and then the colleague’s own message', async () => {
    const w = await answered()
    const question = await w.ask()
    expect(w.asked.map(({ step, model }) => [step, model])).toEqual([
      ['wants', '@cf/cloudflare/clef'],
      ['line', '@cf/cloudflare/clef'],
      ['sure', '@cf/cloudflare/clef'],
      ['verdict', '@cf/cloudflare/clef'],
    ])
    const today = new Date().toISOString().slice(0, 10)
    const options = Object.values(w.asked[1]?.options ?? {})
    expect(options).toContain(
      `${today}. After "${w.cat.name}: how long is the refund period?": ${w.ben.name}: ${ANSWER}`
    )
    expect(w.asked[2]?.state).toMatchObject({
      new_message: QUESTION,
      today,
      earlier_thread: {
        day: today,
        lines: [`${w.cat.name}: how long is the refund period?`, `${w.ben.name}: ${ANSWER}`],
      },
    })
    const [reply, ...more] = await w.seen(w.ann, question.id)
    expect(more).toEqual([])
    expect(reply).toMatchObject({
      author: null,
      rootId: question.id,
      echo: { state: 'answered', sources: [{ id: w.answer.id, channelId: w.support }] },
    })
    expect(reply?.body).toMatch(/^This was answered before\. .+ said on \d+ \w+ \d{4}:\n> /)
    expect(reply?.body).toContain(w.ben.name)
    expect(reply?.body).toContain(ANSWER)
    // The words are never kept a second time.
    const [stored] = await db
      .select({ body: messagingMessages.body })
      .from(messagingMessages)
      .where(eq(messagingMessages.id, reply?.id ?? ''))
    expect(stored?.body).toBe(ANSWERED_BEFORE)
  })

  it.each([
    { says: { wants: 0.39 }, steps: ['wants'], shown: 0 },
    { says: { wants: 0.4 }, steps: ['wants', 'line', 'sure', 'verdict'], shown: 1 },
    { says: { some: 0.49 }, steps: ['wants', 'line', 'sure', 'verdict'], shown: 0 },
    { says: { some: 0.5 }, steps: ['wants', 'line', 'sure', 'verdict'], shown: 1 },
    { says: { sure: 0.69 }, steps: ['wants', 'line', 'sure', 'verdict'], shown: 0 },
    { says: { sure: 0.7 }, steps: ['wants', 'line', 'sure', 'verdict'], shown: 1 },
    // The answer is no, which the choice of a line takes for no answer.
    { says: { some: 0.21, denies: 0.59 }, steps: ['wants', 'line', 'sure', 'verdict'], shown: 0 },
    { says: { some: 0.21, denies: 0.6 }, steps: ['wants', 'line', 'sure', 'verdict'], shown: 1 },
    { says: { some: 0.19, denies: 0.99 }, steps: ['wants', 'line'], shown: 0 },
    // The workspace asks Echo to be surer, or less sure.
    {
      level: 'careful',
      says: { sure: 0.84 },
      steps: ['wants', 'line', 'sure', 'verdict'],
      shown: 0,
    },
    {
      level: 'careful',
      says: { sure: 0.85 },
      steps: ['wants', 'line', 'sure', 'verdict'],
      shown: 1,
    },
    {
      level: 'careful',
      says: { sure: 0, denies: 0.79 },
      steps: ['wants', 'line', 'sure', 'verdict'],
      shown: 0,
    },
    {
      level: 'eager',
      says: { some: 0.34, sure: 0.9 },
      steps: ['wants', 'line', 'sure', 'verdict'],
      shown: 0,
    },
    {
      level: 'eager',
      says: { some: 0.35, sure: 0.5 },
      steps: ['wants', 'line', 'sure', 'verdict'],
      shown: 1,
    },
    {
      level: 'eager',
      says: { some: 0.21, denies: 0.5 },
      steps: ['wants', 'line', 'sure', 'verdict'],
      shown: 1,
    },
  ] as {
    level?: AnswerSureness
    says: Record<string, number>
    steps: string[]
    shown: number
  }[])(
    'R6: $level $says goes as far as $steps, and shows $shown',
    async ({ level, says, steps, shown }) => {
      const w = await answered()
      if (level)
        await db
          .update(messagingNoticing)
          .set({ answerSureness: level })
          .where(eq(messagingNoticing.tenantId, w.tenantId))
      Object.assign(w.says, says)
      const { id } = await w.ask()
      expect(w.asked.map(one => one.step)).toEqual(steps)
      expect(await w.onQuestion(w.ann, id)).toEqual({ reactions: [], replies: shown })
      expect(await w.kept()).toHaveLength(shown)
    }
  )

  it('the same question asked before, and never answered, is no source', async () => {
    const w = await world()
    await w.said(w.cat, QUESTION)
    await w.ask()
    expect(w.asked.map(one => one.step)).toEqual(['wants'])
  })

  it('R6: with no earlier thread the choice is not asked', async () => {
    const w = await world()
    await w.ask()
    expect(w.asked.map(one => one.step)).toEqual(['wants'])
  })

  it('R4: at most 12 threads and 10 lines of each, the latest', async () => {
    const w = await answered()
    for (let n = 0; n < 11; n++) await w.said(w.ben, `reply ${n}!`, w.support, w.first.id)
    for (let n = 0; n < 14; n++) await w.said(w.ben, `refund period, take ${n}`)
    await w.ask()
    const keys = Object.keys(w.asked[1]?.options ?? {}).filter(key => key !== 'none')
    expect(new Set(keys.map(key => key.split('_')[0])).size).toBe(12)
    expect(keys.filter(key => key.endsWith('_l10'))).toEqual([])
    const text = JSON.stringify(w.asked[1]?.options)
    expect(text).not.toContain('reply 0!')
    expect(text).toContain('reply 10!')
  }, 30_000)

  it('R4: the text is read when the job runs, so an edit counts', async () => {
    const w = await answered()
    const question = await send(w.ann, w.open, 'lunch, anyone?', undefined, w.env)
    await call(w.ann, 'PATCH', url(w.open, `messages/${question.id}`), { body: QUESTION })
    await w.look(question.id)
    expect(w.asked[0]?.state).toEqual({ new_message: QUESTION })
  })

  it('R4: what the asker said themselves is an answer too, as everyone reads it', async () => {
    const w = await world()
    await w.said(w.ann, ANSWER)
    const { id } = await w.ask()
    expect((await w.seen(w.owner, id))[0]?.body).toContain(ANSWER)
  })

  it('R4: a job that runs twice shows it once', async () => {
    const w = await answered()
    const question = await w.ask()
    expect(await w.look(question.id)).toEqual([])
    expect(await w.kept()).toHaveLength(1)
  })
})

describe('where an answer may come from', () => {
  it.each(['private', 'dm'] as const)(
    'R4: never a %s conversation, even one the asker is in',
    async kind => {
      const w = await world()
      const closed = await channel(w.tenantId, kind, [w.ann, w.ben], w.ann)
      await w.said(w.ben, ANSWER, closed)
      await w.said(w.ben, 'the refund period is a public matter')
      await w.ask()
      const options = JSON.stringify(w.asked[1]?.options)
      expect(options).toContain('public matter')
      expect(options).not.toContain('30 days')
      expect(await w.kept()).toEqual([])
    }
  )

  it('R4: never another workspace', async () => {
    const other = await answered()
    const w = await world()
    await w.ask()
    expect(w.asked.map(one => one.step)).toEqual(['wants'])
    // Nor is anybody there shown what was found here.
    const question = await other.ask()
    expect((await w.judge(w.ann, question.id, 'not_helpful')).status).toBe(404)
  })

  it('R4: never Echo’s own words, nor a deleted message', async () => {
    const w = await answered()
    await db
      .update(messagingMessages)
      .set({ echoState: 'answered', authorUserId: null, echoQuestionId: w.first.id })
      .where(eq(messagingMessages.id, w.answer.id))
    await w.ask()
    // Only the question is left, which answers nothing.
    expect(w.asked.map(one => one.step)).toEqual(['wants'])
    const second = await answered()
    await call(second.ben, 'DELETE', url(second.support, `messages/${second.answer.id}`))
    await second.ask()
    expect(second.asked.map(one => one.step)).toEqual(['wants'])
  })

  it('R4: nobody the asker has blocked, before and after', async () => {
    const w = await answered()
    const { id } = await w.ask()
    await db
      .insert(messagingBlocks)
      .values({ tenantId: w.tenantId, userId: w.ann.id, blockedUserId: w.ben.id })
    // The reply stays, without the words, and others go on reading them.
    expect(await w.seen(w.ann, id)).toMatchObject([{ body: ANSWERED_BEFORE }])
    expect((await w.seen(w.owner, id))[0]?.body).toContain(ANSWER)
    await w.ask()
    expect(w.asked.map(one => one.step)).toEqual(['wants'])
  })
})

describe('what was decided', () => {
  const OLD = 'we meet at the pub on Friday at 6pm'
  const NOW = 'ok, the Red Lion at 5pm'
  type Extra = Partial<typeof messagingDecisions.$inferInsert>
  async function decided(extra: Extra = {}, oldExtra: Extra = {}) {
    const w = await world()
    const decide = async (messageId: string, more: Extra = {}) => {
      // The message's own time, as the app has it: the database's clock is not this one.
      const [said] = await db
        .select({ at: messagingMessages.createdAt })
        .from(messagingMessages)
        .where(eq(messagingMessages.id, messageId))
      const [row] = await db
        .insert(messagingDecisions)
        .values({
          tenantId: w.tenantId,
          channelId: w.open,
          messageId,
          state: 'recorded',
          decidedAt: said?.at ?? new Date(),
          ...more,
        })
        .returning()
      return row?.id ?? ''
    }
    const old = await w.said(w.ann, OLD, w.open)
    const root = await w.said(w.ben, 'which pub?', w.open)
    // Not in the index yet, as a message of a moment ago is not.
    const now = await send(w.ben, w.open, NOW, root.id, w.env)
    const oldId = await decide(old.id, oldExtra)
    await decide(now.id, { replacesId: oldId, ...extra })
    return { ...w, old, now, decide }
  }
  const options = (w: { asked: Asked[] }) =>
    Object.values(w.asked.find(one => one.step === 'line')?.options ?? {}).slice(1)

  it('answers with the decision that holds, and never offers the one it replaced', async () => {
    const w = await decided()
    w.says.choose = 'Red Lion'
    const question = await w.ask(w.ann, 'when do we meet at the pub?')
    expect(options(w)).toEqual([expect.stringContaining(NOW)])
    // What it is about, from the decision before it.
    expect(options(w)[0]).toContain(`No longer holds: ${w.ann.name}: ${OLD}`)
    expect((await w.kept())[0]).toMatchObject({
      messageId: question.id,
      answerMessageId: w.now.id,
    })
    expect((await w.seen(w.cat, question.id))[0]?.body).toContain(NOW)
  })

  it('before all else that settles it, whatever the choice finds likeliest', async () => {
    const w = await decided()
    await w.said(w.cat, 'the pub is at 9 I think')
    w.says.choose = 'at 9'
    await w.ask(w.ann, 'when do we meet at the pub?')
    expect((await w.kept())[0]?.answerMessageId).toBe(w.now.id)
  })

  it('neither one that is only suggested nor one dismissed changes anything', async () => {
    for (const state of ['suggested', 'dismissed'] as const) {
      const w = await decided({ state })
      w.says.choose = '6pm'
      await w.ask(w.ann, 'when do we meet at the pub?')
      expect((await w.kept())[0]?.answerMessageId).toBe(w.old.id)
    }
  })

  it('one that is over answers nothing, nor does what it replaced', async () => {
    const w = await decided({ lastDay: '2020-01-01' })
    w.says.choose = 'pub'
    await w.ask(w.ann, 'when do we meet at the pub?')
    expect(options(w).join()).not.toMatch(/Red Lion at 5pm|6pm/)
    expect(await w.kept()).toEqual([])
  })

  it('nothing of it for one who blocked its author, not even what it replaced', async () => {
    const w = await decided()
    await db
      .insert(messagingBlocks)
      .values({ tenantId: w.tenantId, userId: w.ann.id, blockedUserId: w.ben.id })
    w.says.choose = 'pub'
    await w.ask(w.ann, 'when do we meet at the pub?')
    expect(options(w)).toEqual([])
    expect(await w.kept()).toEqual([])
  })

  it('never one of a private channel or of another workspace', async () => {
    const [w, other] = [await decided(), await decided()]
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    const secret = await send(w.ann, closed, 'SECRET pub at 3pm', undefined, w.env)
    await w.decide(secret.id, { channelId: closed })
    await other.said(other.ann, 'ELSEWHERE')
    await w.ask(w.ann, 'when do we meet at the pub?')
    expect(options(w)).toHaveLength(1)
    expect(options(w).join()).not.toContain('SECRET')
  })
})

describe('the answer in a sentence', () => {
  const WORDS = 'Yes, for 30 days from the invoice date.'
  /** The workspace's model writes this. What it was given, by call. */
  const writing = (w: Awaited<ReturnType<typeof answered>>, answer = WORDS) =>
    scriptPlatformChat(w.env, [{ toolCalls: [{ name: 'submit_answer', input: { answer } }] }])

  it('is written from the source alone, checked, and shown above who said what', async () => {
    const w = await answered()
    w.says.agrees = 0.9
    const calls = writing(w)
    const { id } = await w.ask()
    expect(calls).toHaveLength(1)
    const given = JSON.stringify(calls[0]?.messages)
    expect(given).toContain('30 days')
    expect(given).toContain('verdict')
    expect(w.asked.map(one => one.step)).toEqual(['wants', 'line', 'sure', 'verdict', 'says'])
    for (const reader of [w.ann, w.owner]) {
      const [reply] = await w.seen(reader, id)
      expect(reply?.body).toMatch(new RegExp(`^${WORDS}\\n.* said on .*:\\n> .*30 days`))
    }
  })

  it('asks the default model of Cloudflare not to think, by the setting it is known to take', async () => {
    const w = await answered()
    writing(w)
    await w.ask()
    const runs = stubs(w.env).ai?.runs.filter(run => run.inputs.messages)
    expect(runs?.map(run => run.inputs.chat_template_kwargs)).toEqual([{ enable_thinking: false }])
  })

  it.each([
    ['the check says it is not what the source says', WORDS, 0.79],
    ['it says no where the answer is yes', 'No, for 30 days from the invoice date.', 0.9],
    ['it only asks again', 'Yes, how long is the refund period?', 0.9],
    ['nothing is written', '', 0.9],
    ['a piece of a tool call is left in it', `${WORDS}</answer>`, 0.9],
    ['it is far too long', 'long '.repeat(100), 0.9],
  ])('is left out where %s', async (_, answer, faithful) => {
    const w = await answered()
    w.says.agrees = 0.9
    w.says.faithful = faithful
    writing(w, answer)
    const { id } = await w.ask()
    expect((await w.seen(w.ann, id))[0]?.body).toMatch(new RegExp(`^${ANSWERED_BEFORE} `))
  })

  it('goes for a reader who may not see its source, once that is edited, and for good once it is deleted', async () => {
    const w = await answered()
    w.says.agrees = 0.9
    writing(w)
    const { id } = await w.ask()
    const body = async (who: Person) => (await w.seen(who, id))[0]?.body
    await db
      .insert(messagingBlocks)
      .values({ tenantId: w.tenantId, userId: w.ann.id, blockedUserId: w.ben.id })
    expect(await body(w.ann)).toBe(ANSWERED_BEFORE)
    expect(await body(w.owner)).toContain(WORDS)
    await db
      .update(messagingMessages)
      .set({ body: 'it is 45 days now', editedAt: new Date(Date.now() + 1000) })
      .where(eq(messagingMessages.id, w.answer.id))
    expect(await body(w.owner)).toContain('45 days')
    expect(await body(w.owner)).not.toContain(WORDS)
    await call(w.ben, 'DELETE', url(w.support, `messages/${w.answer.id}`))
    expect(await body(w.owner)).toBe(ANSWERED_BEFORE)
    expect((await w.kept())[0]?.answerWords).toBeNull()
  })
})

describe('what a look spent', () => {
  const { aiUsage } = allTables(db)
  /** What the decision model spent, and the write each row came with: rows of one statement share it. */
  const spent = (tenantId: string) =>
    db
      .select({ tokens: aiUsage.inputTokens, at: aiUsage.at, write: sql<string>`xmin::text` })
      .from(aiUsage)
      .where(and(eq(aiUsage.tenantId, tenantId), eq(aiUsage.feature, 'knowledge.extraction')))
      .orderBy(aiUsage.at)

  it('is a row for each question asked, written together, each with its own time', async () => {
    const w = await answered()
    await w.ask()
    const rows = await spent(w.tenantId)
    expect(w.asked).toHaveLength(4)
    expect(rows.map(one => one.tokens)).toEqual([10, 10, 10, 10])
    expect(new Set(rows.map(one => one.write)).size).toBe(1)
    expect(rows.at(-1)?.at.getTime()).toBeGreaterThan(rows[0]?.at.getTime() ?? Infinity)
  })

  it('is written when the look fails part of the way', async () => {
    const w = await answered()
    const broken = vi.spyOn(decided, 'withDecisions').mockRejectedValue(new Error('down'))
    try {
      const question = await w.ask()
      expect(broken).toHaveBeenCalled()
      expect(await w.seen(w.ann, question.id)).toEqual([])
    } finally {
      broken.mockRestore()
    }
    expect(await spent(w.tenantId)).toHaveLength(1)
  })

  it('counts an answer that comes after the look has ended', async () => {
    const { tenantId } = await workspace()
    const { knowledgeUsageBook } = await import('@rocketflare/kit-ai/decisions/workspace')
    const book = knowledgeUsageBook(db)
    const row = {
      tenantId,
      feature: 'knowledge.extraction',
      provider: 'workers_ai',
      model: '@cf/cloudflare/clef',
      inputTokens: 10,
    } as const
    await book.add(row)
    expect(await spent(tenantId)).toEqual([])
    await book.close()
    expect(await spent(tenantId)).toHaveLength(1)
    await book.add(row)
    expect(await spent(tenantId)).toHaveLength(2)
    await book.close()
    expect(await spent(tenantId)).toHaveLength(2)
  })
})

describe('a slow model is asked once more', () => {
  const never = () => new Promise<string>(() => {})
  it.each([
    ['not when it answers', [async () => 'first'], 'first'],
    ['when it is late', [never, async () => 'second'], 'second'],
    [
      'when it fails',
      [async () => Promise.reject(new Error('down')), async () => 'second'],
      'second',
    ],
  ])('%s', async (_, turns, answer) => {
    let asked = 0
    expect(await firstOf(() => (turns[asked++] ?? never)(), 5)).toBe(answer)
    expect(asked).toBe(turns.length)
  })
  it('and no more than once', async () => {
    const ask = vi.fn(async () => Promise.reject(new Error('down')))
    await expect(firstOf(ask, 5)).rejects.toThrow('down')
    expect(ask).toHaveBeenCalledTimes(2)
  })
})

describe('a kept fact', () => {
  const VALUE = 'thirty days'
  /** The workspace keeps one fact, from a document or from what Ben said in Support. */
  async function kept(
    from: 'document' | 'chat',
    more: Partial<Parameters<typeof seedFact>[1]> = {}
  ) {
    const w = await world()
    const { tenantId } = w
    await setTestFeature(db, 'knowledge-facts', tenantId, true, w.owner.id)
    w.says.choose = VALUE
    const quote = 'they get thirty days for a refund'
    const document = await seedDocument(db, { tenantId, title: 'Refund policy' })
    const said = from === 'chat' ? await send(w.ben, w.support, quote, undefined, w.env) : null
    if (said) {
      const { documents } = allTables(db)
      await db
        .update(documents)
        .set({ domain: 'messaging', source: chatFactsSource(w.support), content: quote })
        .where(eq(documents.id, document.id))
      await db.insert(messagingFactStretches).values({
        tenantId,
        channelId: w.support,
        placeId: w.support,
        firstSeq: said.seq,
        lastSeq: said.seq,
        documentId: document.id,
        lines: [{ messageId: said.id, start: 0, end: quote.length }],
      })
    }
    const about = await seedEntity(db, { tenantId, name: 'Refunds', type: 'ask-echo.project' })
    const fact = await seedFact(db, {
      tenantId,
      entityId: about.id,
      entityType: 'ask-echo.project',
      documentId: document.id,
      key: 'refund_period',
      value: VALUE,
      quote,
      ...more,
    })
    const { knowledgeFacts } = allTables(db)
    if (said)
      await db
        .update(knowledgeFacts)
        .set({ sourceKind: 'chat', charStart: 0, charEnd: quote.length })
        .where(eq(knowledgeFacts.id, fact.id))
    const change = (set: object) =>
      db.update(knowledgeFacts).set(set).where(eq(knowledgeFacts.id, fact.id))
    return { ...w, document, said, about, fact, quote, change }
  }

  it('from a document: the fact, the document’s words and links to both', async () => {
    const w = await kept('document')
    const { id } = await w.ask()
    expect(Object.values(w.asked[1]?.options ?? {})).toContainEqual(
      expect.stringContaining(`Refunds (project), refund period: ${VALUE}. From: ${w.quote}`)
    )
    for (const reader of [w.ann, w.owner])
      expect(await w.seen(reader, id)).toMatchObject([
        {
          body: `From what the workspace keeps: Refunds, refund period: ${VALUE}.\n> ${w.quote}`,
          echo: {
            documents: [{ id: w.document.id, title: 'Refund policy' }],
            kept: [{ type: 'ask-echo.project', id: w.about.id, name: 'Refunds' }],
          },
        },
      ])
    expect((await w.judge(w.ann, id, 'not_helpful')).status).toBe(204)
    expect(await w.seen(w.owner, id)).toEqual([])
  })

  it('is said before the message it was read from, though the choice finds that one', async () => {
    const w = await kept('chat')
    await runQueuedJobs(w.env, db, INDEX_THREAD_JOB)
    w.says.choose = `: ${w.quote}`
    const { id } = await w.ask()
    const options = Object.values(w.asked[1]?.options ?? {})
    expect(options.filter(one => one.includes(w.quote))).toHaveLength(2)
    expect(await w.seen(w.ann, id)).toMatchObject([
      { body: expect.stringContaining('From what the workspace keeps') },
    ])
  })

  it('gives way to what was said on a later day, and to nothing else', () => {
    const one = (day: string, factId?: string) => ({
      some: 1,
      thread: { channel: '#a', lines: [] },
      line: { day, said: '', answer: { factId } },
    })
    const fact = one('2026-12-02', 'fact')
    const [older, sameDay, later] = ['01', '02', '03'].map(d => one(`2026-12-${d}`))
    if (!older || !sameDay || !later) throw new Error('three days')
    expect(bestOf([fact, older, sameDay])).toBe(fact)
    expect(bestOf([fact, sameDay, later])).toBe(later)
    expect(bestOf([older, later])).toBe(older)
    expect(bestOf([])).toBeUndefined()
  })

  it('from chat: with who said it, linked to their message', async () => {
    const w = await kept('chat')
    const { id } = await w.ask()
    const [reply] = await w.seen(w.owner, id)
    expect(reply?.body).toContain(`Refunds, refund period: ${VALUE}. ${w.ben.name} said on`)
    expect(reply?.echo).toMatchObject({ sources: [{ id: w.said?.id }] })
    expect(reply?.echo).not.toHaveProperty('documents')
  })

  it('from chat: nothing of it for whoever blocked its author, or once the message is deleted', async () => {
    const w = await kept('chat')
    const { id } = await w.ask()
    await db
      .insert(messagingBlocks)
      .values({ tenantId: w.tenantId, userId: w.owner.id, blockedUserId: w.ben.id })
    expect(await w.seen(w.owner, id)).toMatchObject([{ body: ANSWERED_BEFORE }])
    expect((await w.seen(w.owner, id))[0]?.echo).not.toHaveProperty('kept')
    expect((await w.seen(w.ann, id))[0]?.body).toContain(VALUE)
    await w.ask(w.owner)
    expect(JSON.stringify(w.asked)).not.toContain(VALUE)
    await call(w.ben, 'DELETE', url(w.support, `messages/${w.said?.id}`))
    expect(await w.seen(w.ann, id)).toMatchObject([{ body: ANSWERED_BEFORE }])
  })

  it('not once somebody said it is not right, nor when its document is closed', async () => {
    const w = await kept('document')
    const { id } = await w.ask()
    const { documents } = allTables(db)
    const open = (visibility: 'groups' | 'tenant') =>
      db.update(documents).set({ visibility }).where(eq(documents.id, w.document.id))
    await open('groups')
    expect(await w.seen(w.ann, id)).toMatchObject([{ body: ANSWERED_BEFORE }])
    await open('tenant')
    expect((await w.seen(w.ann, id))[0]?.body).toContain(VALUE)
    await w.change({ state: 'rejected' })
    expect(await w.seen(w.ann, id)).toMatchObject([{ body: ANSWERED_BEFORE }])
  })

  it.each(['unconfirmed', 'rejected', 'superseded'] as const)(
    'one that is %s answers nothing',
    async state => {
      const w = await kept('document', { state })
      await w.ask()
      expect(JSON.stringify(w.asked)).not.toContain(VALUE)
    }
  )

  it('none while facts are off', async () => {
    const w = await kept('document')
    await setTestFeature(db, 'knowledge-facts', w.tenantId, false, w.owner.id)
    await w.ask()
    expect(JSON.stringify(w.asked)).not.toContain(VALUE)
  })
})

describe('the eyes', () => {
  const EYES = [{ emoji: LOOKING_EMOJI, count: 1, mine: false, names: ['Echo'] }]

  it('R4: on the question for everyone while Echo looks, and gone with the answer', async () => {
    const w = await answered()
    const question = await send(w.ann, w.open, QUESTION, undefined, w.env)
    const during: Record<string, unknown> = {}
    w.says.during = async step => {
      during[step] = (await w.onQuestion(w.owner, question.id)).reactions
    }
    await w.look(question.id)
    // Most messages are no question, and nothing shows that they were looked at.
    expect(during).toEqual({ wants: [], line: EYES, sure: EYES, verdict: EYES })
    expect(await w.onQuestion(w.owner, question.id)).toEqual({ reactions: [], replies: 1 })
  })

  it('R4: open tabs are told when they come and when they go', async () => {
    const w = await answered()
    const question = await send(w.ann, w.open, QUESTION, undefined, w.env)
    const { rev } = (await page(w.ann, w.open)).items.at(-1) ?? { rev: 0 }
    let there = 0
    w.says.sure = 0
    w.says.during = async step => {
      if (step !== 'line') return
      const [changed] = (await changes(w.owner, w.open, rev)).items
      expect(changed).toMatchObject({ id: question.id, reactions: EYES })
      there = changed?.rev ?? 0
      expect(told(w.env, messagingChangesEntity(w.open))).toEqual(['everyone'])
      stubs(w.env).hub.broadcasts.length = 0
    }
    await w.look(question.id)
    expect((await changes(w.owner, w.open, there)).items).toMatchObject([
      { id: question.id, reactions: [], thread: null },
    ])
    expect(told(w.env, messagingChangesEntity(w.open))).toEqual(['everyone'])
  })

  it('R4: counted with the same emoji of a person', async () => {
    const w = await answered()
    const question = await send(w.ann, w.open, QUESTION, undefined, w.env)
    await call(w.ben, 'PUT', url(w.open, `messages/${question.id}/reactions`), {
      emoji: LOOKING_EMOJI,
      on: true,
    })
    let during: unknown
    w.says.during = async step => {
      if (step === 'line') during = (await w.onQuestion(w.ben, question.id)).reactions
    }
    await w.look(question.id)
    expect(during).toEqual([
      { emoji: LOOKING_EMOJI, count: 2, mine: true, names: [w.ben.name, 'Echo'] },
    ])
    expect((await w.onQuestion(w.ben, question.id)).reactions).toMatchObject([{ count: 1 }])
  })

  it('R6: a look that was cut off shows for five minutes, and another may begin', async () => {
    const w = await answered()
    const question = await send(w.ann, w.open, QUESTION, undefined, w.env)
    const row = { tenantId: w.tenantId, channelId: w.open, messageId: question.id }
    await db.insert(messagingEarlierAnswers).values({ ...row, userId: w.ann.id })
    expect((await w.onQuestion(w.ann, question.id)).reactions).toEqual(EYES)
    // Another run is at it.
    expect(await w.look(question.id)).toEqual(['wants'])
    await db
      .update(messagingEarlierAnswers)
      .set({ createdAt: sql`now() - interval '6 minutes'` })
      .where(eq(messagingEarlierAnswers.messageId, question.id))
    expect((await w.onQuestion(w.ann, question.id)).reactions).toEqual([])
    await w.look(question.id)
    expect(await w.seen(w.ann, question.id)).toHaveLength(1)
  })
})

describe('the reply', () => {
  it('R4: everyone reads it, and the asker has a thread to read', async () => {
    const w = await answered()
    const question = await w.ask()
    for (const who of [w.ann, w.owner, w.ben])
      expect((await w.seen(who, question.id))[0]?.body).toContain(ANSWER)
    expect(await threads(w.ann)).toEqual([question.id])
    // Its asker alone may judge it.
    expect((await w.seen(w.ann, question.id))[0]?.echo?.mayJudge).toBe(true)
    expect((await w.seen(w.owner, question.id))[0]?.echo).not.toHaveProperty('mayJudge')
    for (const who of [w.owner, w.admin, w.ben]) {
      const res = await w.judge(who, question.id, 'not_helpful')
      expect(res.status).toBe(404)
      expect(await json(res)).toMatchObject({ statusCode: 404 })
    }
    expect((await w.judge({ ...w.ann, headers: {} }, question.id, 'helped')).status).toBe(401)
    expect(await w.seen(w.ann, question.id)).toHaveLength(1)
  })

  it('R4: "Helpful" keeps it and is asked once', async () => {
    const w = await answered()
    const question = await w.ask()
    expect((await w.judge(w.ann, question.id, 'helped')).status).toBe(204)
    const [reply] = await w.seen(w.ann, question.id)
    expect(reply?.body).toContain(ANSWER)
    expect(reply?.echo).not.toHaveProperty('mayJudge')
  })

  it('R4: "Not helpful" deletes it for everyone, and it is not given again', async () => {
    const w = await answered()
    const question = await w.ask()
    expect((await w.judge(w.ann, question.id, 'not_helpful')).status).toBe(204)
    for (const who of [w.ann, w.owner]) expect(await w.seen(who, question.id)).toEqual([])
    expect((await w.onQuestion(w.owner, question.id)).replies).toBe(0)
    expect(await w.look(question.id)).toEqual([])
    expect(await w.kept()).toMatchObject([{ state: 'not_helpful' }])
  })

  it('R4: a verdict that is neither is refused, and so is a guest’s', async () => {
    const w = await answered()
    const question = await w.ask()
    expect((await w.judge(w.ann, question.id, 'shown')).status).toBe(400)
    await db
      .update(tenantUsers)
      .set({ role: GUEST_ROLE })
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, w.ann.id)))
    expect((await w.judge(w.ann, question.id, 'not_helpful')).status).toBe(403)
  })

  it.each<[string, (w: Awaited<ReturnType<typeof answered>>) => Promise<unknown>]>([
    [
      'the answer is deleted',
      w => call(w.ben, 'DELETE', url(w.support, `messages/${w.answer.id}`)),
    ],
    [
      'its channel is made private, even for one who is in it',
      w =>
        db
          .update(messagingChannels)
          .set({ kind: 'private' })
          .where(eq(messagingChannels.id, w.support)),
    ],
  ])('R4: it says none of the words once %s', async (_, change) => {
    const w = await answered()
    const question = await w.ask()
    await change(w)
    for (const who of [w.ann, w.owner])
      expect(await w.seen(who, question.id)).toMatchObject([{ body: ANSWERED_BEFORE }])
  })

  it('R4: Echo, asked in the thread later, is given the words and not only that there were some', async () => {
    const w = await answered()
    const question = await w.ask()
    const { id } = await send(w.ann, w.open, '<@echo> is that still so?', question.id, w.env)
    const read = await readQuestion(
      { db, tenantId: w.tenantId, userId: w.ann.id },
      { channelId: w.open, messageId: id }
    )
    expect(read?.thread.map(one => one.text).join(' ')).toContain(ANSWER)
  })

  it('R4: a word of thanks under it asks Echo nothing', async () => {
    const w = await answered()
    const question = await w.ask()
    await send(w.ann, w.open, 'thanks, that is it', question.id, w.env)
    expect(await w.seen(w.ann, question.id)).toHaveLength(1)
  })

  it.each(['workspace', 'own'] as const)(
    'R5: nothing is said where the %s switch goes off while it is looking',
    async whose => {
      const w = await answered()
      w.says.during = async step => {
        if (step === 'sure') await w.turnOff(whose)
      }
      const { id } = await w.ask()
      expect(w.asked).toHaveLength(4)
      expect(await w.kept()).toEqual([])
      expect(await w.onQuestion(w.ann, id)).toEqual({ reactions: [], replies: 0 })
    }
  )

  it('R4: nobody who replies first is answered over', async () => {
    const w = await answered()
    const question = await send(w.ann, w.open, QUESTION, undefined, w.env)
    w.says.during = async step => {
      if (step === 'sure') await send(w.ben, w.open, '30 days', question.id, w.env)
    }
    expect(await w.look(question.id)).toHaveLength(4)
    expect(await w.kept()).toEqual([])
    expect(await w.onQuestion(w.ann, question.id)).toEqual({ reactions: [], replies: 1 })
  })

  it('R4: an edit while it looks is looked into once more, by its new words', async () => {
    const w = await answered()
    const question = await send(w.ann, w.open, QUESTION, undefined, w.env)
    let edits = 0
    w.says.during = async step => {
      if (step !== 'sure') return
      edits += 1
      await call(w.ann, 'PATCH', url(w.open, `messages/${question.id}`), {
        body: `${QUESTION} (${edits})`,
      })
    }
    expect(await w.look(question.id)).toHaveLength(8)
    expect(w.asked[4]?.state).toEqual({ new_message: `${QUESTION} (1)` })
    // Changed again: whoever is still writing has not asked yet.
    expect(await w.kept()).toEqual([])
    expect(await w.onQuestion(w.ann, question.id)).toEqual({ reactions: [], replies: 0 })
  })
})

it.each(['wants', 'line', 'sure'])(
  'R6: when the model fails at "%s", nothing is said, tried again, or put in a log',
  async step => {
    const w = await answered()
    w.says.during = async now => {
      if (now === step) throw new Error(`could not read: ${QUESTION} ${ANSWER}`)
    }
    const question = await send(w.ann, w.open, QUESTION, undefined, w.env)
    expect((await w.look(question.id)).filter(one => one !== 'verdict').at(-1)).toBe(step)
    expect(await w.kept()).toEqual([])

    const lines: unknown[] = []
    const log = (...line: unknown[]) => void lines.push(line)
    const logger = { debug: log, info: log, warn: log, error: log }
    await handleEarlierAnswer(
      { payload: { channelId: w.open, messageId: question.id } } as never,
      makeJobCtx({ db, env: w.env, logger: logger as never }) as never
    )
    const written = JSON.stringify(lines)
    expect(lines.length).toBeGreaterThan(0)
    expect(written).not.toContain('refund')
    expect(written).not.toContain(w.ben.name)
  },
  20_000
)

describe('the trace of a search', () => {
  it('says that it looked and what it asked of Clef, never the question', async () => {
    const w = await answered({ OBSERVABILITY_CAPTURE_CONTENT: 'true' })
    await w.ask()
    const { aiSpans } = allTables(db)
    const spans = await db.select().from(aiSpans).where(eq(aiSpans.tenantId, w.tenantId))
    const root = spans.find(one => one.name === `invoke_workflow ${EARLIER_ANSWER_JOB}`)
    const within = spans.filter(one => one.traceId === root?.traceId)
    expect(within.map(one => one.name)).toEqual(
      expect.arrayContaining(['decide workers_ai', 'retrieval search_chunks'])
    )
    expect(within.every(one => one.content === null)).toBe(true)
    expect(JSON.stringify(within)).not.toMatch(/refund/)
  })
})

// Last in the file: `scriptDecisions` answers for whatever comes after it.
describe('a workspace with a decision model of its own', () => {
  it('the workspace’s own decision model is asked in the place of Clef', async () => {
    const w = await answered()
    const ask = vi.fn(() => ({ wants: { type: 'noul' as const, noul: 0, confidence: 1 } }))
    scriptDecisions(ask)
    await w.ask()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(w.asked).toEqual([])
  })
})
