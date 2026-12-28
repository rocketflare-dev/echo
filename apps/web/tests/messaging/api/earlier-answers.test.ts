/**
 * A question answered before (`@rocketflare/shared/answered-before`): which messages are looked into, the steps and their
 * limits, where an answer may come from, and who is shown it. Clef is a fake here: how well it judges is measured by
 * apps/evals/scripts/chat-signals.
 */
import { tenants, tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createTestEnv,
  json,
  runQueuedJobs,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { makeJobCtx, makeRequestCtx } from '@rocketflare/kit-testkit/unit'
import {
  EARLIER_ANSWER_JOB,
  EARLIER_ANSWERS_A_DAY,
  type EarlierAnswer,
  earlierAnswersSchema,
  MESSAGING_EARLIER_ANSWERS_ENTITY,
} from '@rocketflare/shared/answered-before/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { INDEX_THREAD_JOB } from '@rocketflare/shared/messaging/index'
import { and, eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  messagingBlocks,
  messagingChannels,
  messagingEarlierAnswers,
  messagingMessages,
  messagingNoticing,
  messagingOwnNoticing,
} from '@/messaging/db/schema'
import { handleEarlierAnswer } from '@/messaging/server/earlier-answers/job'
import { type JustSent, queueEarlierAnswer } from '@/messaging/server/earlier-answers/queue'
import { conversation, ids, type Person, told } from './conversation'

const db = setupTestDatabase()
const { workspace, channel, leave, send, call, url } = conversation(db)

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
    if (step !== 'line')
      return { answers: { [step]: { type: 'noul', noul: says[step as 'wants'] } }, usage }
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
  const seen = async (who: Person, channelId = open): Promise<EarlierAnswer[]> => {
    const res = await call(who, 'GET', url(channelId, 'earlier-answers'))
    expect(res.status).toBe(200)
    return earlierAnswersSchema.parse(await json(res)).items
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
        .insert(messagingNoticing)
        .values({ tenantId: w.tenantId, decisions: true, earlierAnswers: false })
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
    queueEarlierAnswer(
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

  it('R6: a new message by a person in a public channel, 20 seconds later', async () => {
    expect(await queued({}, { actor: session })).toEqual([
      [
        { type: EARLIER_ANSWER_JOB, payload: { channelId: sent.channel.id, messageId: sent.id } },
        { delaySeconds: 20 },
      ],
    ])
  })

  it.each<[string, Partial<JustSent>, object?]>([
    ['in a private channel', { channel: { ...sent.channel, kind: 'private' } }],
    ['in a direct message', { channel: { ...sent.channel, kind: 'dm' } }],
    ['that is a reply', { rootId: crypto.randomUUID() }],
    ['that asks Echo', { asked: true }],
    ['from a connected app', { fromApp: true }],
    ['with only files', { body: ' ' }],
    ['that is an ok', { body: 'ok' }],
    ['by a guest', {}, { role: GUEST_ROLE }],
    ['by an API key', {}, { actor: { kind: 'person', via: 'apiKey' } }],
  ])('R6: never one %s', async (_, change, as = {}) => {
    expect(await queued(change, { actor: session, ...as })).toEqual([])
  })
})

describe('a real send', () => {
  const looked = (env: Env) =>
    stubs(env).queue.messages.flatMap(({ body }) => {
      const job = body as { type: string; payload: unknown }
      return job.type === EARLIER_ANSWER_JOB ? [job.payload] : []
    })

  it('R6: queues the look for a message in a public channel, and for no reply to it', async () => {
    const w = await world()
    stubs(w.env).queue.clear()
    const { id } = await send(w.ann, w.open, QUESTION, undefined, w.env)
    expect(looked(w.env)).toEqual([{ channelId: w.open, messageId: id }])
    await send(w.ben, w.open, 'let me look', id, w.env)
    expect(looked(w.env)).toHaveLength(1)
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

  it('R6: five a day for one person, and the next day again', async () => {
    const w = await answered()
    for (let n = 0; n < EARLIER_ANSWERS_A_DAY; n++) await w.ask()
    expect(await w.kept()).toHaveLength(EARLIER_ANSWERS_A_DAY)
    const sixth = await w.ask()
    expect(stubs(w.env).ai?.runs).toEqual([])
    // Another person has five of their own.
    await w.ask(w.owner)
    expect(await w.kept()).toHaveLength(EARLIER_ANSWERS_A_DAY + 1)
    await db
      .update(messagingEarlierAnswers)
      .set({ createdAt: sql`now() - interval '25 hours'` })
      .where(eq(messagingEarlierAnswers.userId, w.ann.id))
    await w.look(sixth.id)
    expect(await w.kept()).toHaveLength(EARLIER_ANSWERS_A_DAY + 2)
  })
})

describe('the steps', () => {
  it('R4: a small check, the choice, a second look, and then the colleague’s own message', async () => {
    const w = await answered()
    const question = await w.ask()
    expect(w.asked.map(({ step, model }) => [step, model])).toEqual([
      ['wants', '@cf/cloudflare/clef-flash'],
      ['line', '@cf/cloudflare/clef'],
      ['sure', '@cf/cloudflare/clef'],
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
    expect(await w.seen(w.ann)).toMatchObject([
      {
        messageId: question.id,
        answer: {
          channelId: w.support,
          messageId: w.answer.id,
          rootId: w.first.id,
          author: { id: w.ben.id },
          text: ANSWER,
        },
      },
    ])
  })

  it.each([
    { says: { wants: 0.39 }, steps: ['wants'], shown: 0 },
    { says: { wants: 0.4 }, steps: ['wants', 'line', 'sure'], shown: 1 },
    { says: { some: 0.49 }, steps: ['wants', 'line'], shown: 0 },
    { says: { some: 0.5 }, steps: ['wants', 'line', 'sure'], shown: 1 },
    { says: { sure: 0.69 }, steps: ['wants', 'line', 'sure'], shown: 0 },
    { says: { sure: 0.7 }, steps: ['wants', 'line', 'sure'], shown: 1 },
  ])('R6: $says goes as far as $steps, and shows $shown', async ({ says, steps, shown }) => {
    const w = await answered()
    Object.assign(w.says, says)
    await w.ask()
    expect(w.asked.map(one => one.step)).toEqual(steps)
    expect(await w.seen(w.ann)).toHaveLength(shown)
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
    expect(w.asked[0]?.state).toEqual({ message: QUESTION })
  })

  it('R4: what the asker said themselves is not their answer', async () => {
    const w = await world()
    await w.said(w.ann, ANSWER)
    await w.ask()
    expect(w.asked.map(one => one.step)).toEqual(['wants'])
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
    expect((await call(w.ann, 'GET', url(other.open, 'earlier-answers'))).status).toBe(404)
    expect((await w.judge(w.ann, question.id, 'closed')).status).toBe(404)
  })

  it('R4: never Echo’s own words, nor a deleted message', async () => {
    const w = await answered()
    await db
      .update(messagingMessages)
      .set({ echoState: 'answered', authorUserId: null, echoQuestionId: w.first.id })
      .where(eq(messagingMessages.id, w.answer.id))
    await w.ask()
    expect(JSON.stringify(w.asked[1]?.options)).not.toContain('30 days')
    const second = await answered()
    await call(second.ben, 'DELETE', url(second.support, `messages/${second.answer.id}`))
    await second.ask()
    expect(JSON.stringify(second.asked[1]?.options)).not.toContain('30 days')
  })

  it('R4: nobody the asker has blocked, before and after', async () => {
    const w = await answered()
    await w.ask()
    expect(await w.seen(w.ann)).toHaveLength(1)
    await db
      .insert(messagingBlocks)
      .values({ tenantId: w.tenantId, userId: w.ann.id, blockedUserId: w.ben.id })
    expect(await w.seen(w.ann)).toEqual([])
    await w.ask()
    expect(JSON.stringify(w.asked[1]?.options)).not.toContain('30 days')
  })
})

describe('who is shown it, and until when', () => {
  it('R4: only the person who asked, and only they are told', async () => {
    const w = await answered()
    stubs(w.env).hub.broadcasts.length = 0
    const question = await w.ask()
    expect(told(w.env, MESSAGING_EARLIER_ANSWERS_ENTITY)).toEqual(ids(w.ann))
    for (const who of [w.owner, w.admin, w.ben]) {
      expect(await w.seen(who)).toEqual([])
      const res = await w.judge(who, question.id, 'closed')
      expect(res.status).toBe(404)
      expect(await json(res)).toMatchObject({ statusCode: 404 })
    }
    expect(await w.seen(w.ann)).toHaveLength(1)
    // In the channel it was asked in, not the answer's.
    expect(await w.seen(w.ann, w.support)).toEqual([])
    expect(
      (await call({ ...w.ann, headers: {} }, 'GET', url(w.open, 'earlier-answers'))).status
    ).toBe(401)
  })

  it('R4: never a guest', async () => {
    const w = await answered()
    const question = await w.ask()
    const closed = await channel(w.tenantId, 'private', [w.ann])
    await db
      .update(tenantUsers)
      .set({ role: GUEST_ROLE })
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, w.ann.id)))
    expect((await call(w.ann, 'GET', url(w.open, 'earlier-answers'))).status).toBe(404)
    expect((await call(w.ann, 'GET', url(closed, 'earlier-answers'))).status).toBe(403)
    expect((await w.judge(w.ann, question.id, 'closed')).status).toBe(403)
  })

  it.each<[string, (w: Awaited<ReturnType<typeof answered>>, id: string) => Promise<unknown>]>([
    ['somebody replies', (w, id) => send(w.ben, w.open, '30 days', id, w.env)],
    [
      'the answer is deleted',
      w => call(w.ben, 'DELETE', url(w.support, `messages/${w.answer.id}`)),
    ],
    ['the question is deleted', (w, id) => call(w.ann, 'DELETE', url(w.open, `messages/${id}`))],
    [
      'the answer’s channel is made private, with the asker in it',
      w =>
        db
          .update(messagingChannels)
          .set({ kind: 'private' })
          .where(eq(messagingChannels.id, w.support)),
    ],
    [
      'a week has passed',
      (_, id) =>
        db
          .update(messagingMessages)
          .set({ createdAt: sql`now() - interval '8 days'` })
          .where(eq(messagingMessages.id, id)),
    ],
  ])('R4: it goes once %s', async (_, change) => {
    const w = await answered()
    const question = await w.ask()
    expect(await w.seen(w.ann)).toHaveLength(1)
    await change(w, question.id)
    expect(await w.seen(w.ann)).toEqual([])
  })

  it.each(['workspace', 'own'] as const)('R5: turning the %s switch off hides it', async whose => {
    const w = await answered()
    await w.ask()
    await w.turnOff(whose)
    expect(await w.seen(w.ann)).toEqual([])
  })

  it.each(['workspace', 'own'] as const)(
    'R5: nothing is kept where the %s switch goes off while it is looking',
    async whose => {
      const w = await answered()
      w.says.during = async step => {
        if (step === 'sure') await w.turnOff(whose)
      }
      await w.ask()
      expect(w.asked).toHaveLength(3)
      expect(await w.kept()).toEqual([])
      expect(told(w.env, MESSAGING_EARLIER_ANSWERS_ENTITY)).toEqual([])
    }
  )

  it('R4: nothing is kept where a reply or an edit comes while it is looking', async () => {
    const w = await answered()
    const question = await send(w.ann, w.open, QUESTION, undefined, w.env)
    w.says.during = async step => {
      if (step === 'sure')
        await call(w.ann, 'PATCH', url(w.open, `messages/${question.id}`), { body: 'Never mind' })
    }
    await w.look(question.id)
    expect(await w.kept()).toEqual([])
    w.says.during = async step => {
      if (step === 'sure') await send(w.ben, w.open, '30 days', question.id, w.env)
    }
    expect(await w.look(question.id)).toHaveLength(3)
    expect(await w.kept()).toEqual([])
  })

  it.each(['helped', 'not_helpful', 'closed'])(
    'R4: after "%s" it is never shown again',
    async verdict => {
      const w = await answered()
      const question = await w.ask()
      expect((await w.judge(w.ann, question.id, verdict)).status).toBe(204)
      expect(await w.seen(w.ann)).toEqual([])
      expect(await w.look(question.id)).toEqual([])
      expect(await w.seen(w.ann)).toEqual([])
      expect(await w.kept()).toMatchObject([{ state: verdict }])
    }
  )

  it('R4: a verdict that is none of the three is refused', async () => {
    const w = await answered()
    const question = await w.ask()
    expect((await w.judge(w.ann, question.id, 'shown')).status).toBe(400)
  })

  it('R4: still there for one who has left the channel, which they may read', async () => {
    const w = await answered()
    await w.ask()
    await leave(w.open, w.ann)
    expect(await w.seen(w.ann)).toHaveLength(1)
  })
})

it.each(['wants', 'line', 'sure'])(
  'R6: when the model fails at "%s", nothing is shown, tried again, or said in a log',
  async step => {
    const w = await answered()
    w.says.during = async now => {
      if (now === step) throw new Error(`could not read: ${QUESTION} ${ANSWER}`)
    }
    const question = await send(w.ann, w.open, QUESTION, undefined, w.env)
    expect((await w.look(question.id)).at(-1)).toBe(step)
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
