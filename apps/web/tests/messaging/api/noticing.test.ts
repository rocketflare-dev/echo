/**
 * What Echo notices in conversations (`@rocketflare/shared/signals-reading`): what is read and by whom, who gets a row of
 * it and nobody else, the switches, and what an edit, a deletion, leaving, a failed call and the day's cap do.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createTestEnv,
  createTestSession,
  createTestUser,
  json,
  request,
  runQueuedJobs,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { makeJobCtx } from '@rocketflare/kit-testkit/unit'
import { messagingDecisionsEntity } from '@rocketflare/shared/decisions/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { MESSAGING_HOME_ENTITY } from '@rocketflare/shared/home/index'
import { UNREAD_MAX } from '@rocketflare/shared/pause-reading/index'
import {
  MESSAGING_NOTICING_ENTITY,
  NOTICE_JOB,
  type Noticing,
  noticingSchema,
} from '@rocketflare/shared/signals-reading/index'
import { and, eq, sql } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  messagingBlocks,
  messagingChannels,
  messagingDecisions,
  messagingHomeItems,
  messagingMessages,
  messagingNoticeReading,
} from '@/messaging/db/schema'
import { sweepNotices } from '@/messaging/server/noticing/sweep'
import { conversation, ids, type Person, told } from './conversation'

const db = setupTestDatabase()
const { person, workspace, channel, send, call, url } = conversation(db)
const API = '/api/messaging'

afterEach(() => vi.restoreAllMocks())

interface Asked {
  state: { chat?: { line: number; said: string }[]; new_decision?: string }
  questions: Record<string, { type: string; criteria?: Record<string, string> }>
}
/** What Clef says yes to: a piece of the line, for each kind. An `open` line stays open when asked again. */
interface Yes {
  decision?: string[]
  promise?: string[]
  open?: string[]
  done?: string[]
  /** The text of the decision a new one replaces. */
  replaces?: string
}

async function world(overrides: Parameters<typeof createTestEnv>[0] = {}) {
  const w = await workspace()
  const env = createTestEnv(overrides)
  const { ai } = stubs(env)
  if (!ai) throw new Error('no model to fake')
  const embed = ai.respond
  let tokens = 100
  /** Runs before an answer is given, while the call is in flight. */
  let during: (() => Promise<unknown>) | null = null
  let yes: Yes = {}
  let failing = false
  ai.respond = async (model, inputs) => {
    if (!inputs.questions) return embed(model, inputs)
    if (failing) throw new Error('no capacity')
    const { state, questions } = inputs as unknown as Asked
    const meanwhile = during
    during = null
    await meanwhile?.()
    return {
      answers: Object.fromEntries(
        Object.entries(questions).map(([id, question]) => {
          if (question.type === 'choice') {
            const chosen = Object.entries(question.criteria ?? {}).find(
              ([key, text]) => key !== 'none' && yes.replaces && text.includes(yes.replaces)
            )?.[0]
            const probabilities = Object.fromEntries(
              Object.keys(question.criteria ?? {}).map(key => [
                key,
                key === (chosen ?? 'none') ? 1 : 0,
              ])
            )
            return [id, { type: 'choice', choice: chosen ?? 'none', probabilities }]
          }
          const [kind = '', line] = id.split('_')
          const said = state.chat?.[Number(line)]?.said ?? ''
          const wanted = yes[(kind === 'answered' ? 'open' : kind) as keyof Yes] ?? []
          return [
            id,
            { type: 'noul', noul: [wanted].flat().some(one => said.includes(one)) ? 0.9 : 0.1 },
          ]
        })
      ),
      usage: { input_tokens: tokens },
    }
  }
  const clef = {
    says: (answers: Yes) => {
      yes = answers
    },
    during: (run: () => Promise<unknown>) => {
      during = run
    },
    fails: (on: boolean) => {
      failing = on
    },
    costs: (input: number) => {
      tokens = input
    },
    calls: () =>
      ai.runs.filter(run => run.inputs.questions).map(run => run.inputs as unknown as Asked),
    lines: () => clef.calls().map(one => one.state.chat?.map(line => line.said) ?? []),
  }
  const say = (who: Person, channelId: string, body: string, rootId?: string) =>
    send(who, channelId, body, rootId, env)
  const minutesPass = async (minutes: number) => {
    const back = sql`make_interval(mins => ${minutes}::int)`
    const r = messagingNoticeReading
    await db
      .update(messagingMessages)
      .set({ createdAt: sql`${messagingMessages.createdAt} - ${back}` })
      .where(eq(messagingMessages.tenantId, w.tenantId))
    await db
      .update(r)
      // `updatedAt` is the claim of a reading: time passes for it too.
      .set({
        lastMessageAt: sql`${r.lastMessageAt} - ${back}`,
        createdAt: sql`${r.createdAt} - ${back}`,
        updatedAt: sql`${r.updatedAt} - ${back}`,
      })
      .where(eq(r.tenantId, w.tenantId))
  }
  const read = () => runQueuedJobs(env, db, NOTICE_JOB)
  const quiet = async () => {
    await minutesPass(16)
    return read()
  }
  const items = async () =>
    (
      await db
        .select()
        .from(messagingHomeItems)
        .where(eq(messagingHomeItems.tenantId, w.tenantId))
        .orderBy(messagingHomeItems.createdAt, messagingHomeItems.kind)
    ).map(({ userId, kind, messageId, doneAt, settledAt }) => ({
      userId,
      kind,
      messageId,
      done: doneAt !== null,
      settled: settledAt !== null,
    }))
  const item = (who: Person, kind: string, message: { id: string }, settled = false) => ({
    userId: who.id,
    kind,
    messageId: message.id,
    done: false,
    settled,
  })
  const decisions = () =>
    db
      .select()
      .from(messagingDecisions)
      .where(eq(messagingDecisions.tenantId, w.tenantId))
      .orderBy(messagingDecisions.createdAt)
  const marks = () =>
    db.select().from(messagingNoticeReading).where(eq(messagingNoticeReading.tenantId, w.tenantId))
  const queued = () =>
    stubs(env).queue.messages.filter(({ body }) => (body as { type: string }).type === NOTICE_JOB)
  const sweep = () => sweepNotices({ ...makeJobCtx({ db, env }), tenantId: w.tenantId } as never)
  const turn = async (who: Person, which: 'mine' | 'workspace', body: object) =>
    call(who, 'PUT', `${API}/noticing/${which}`, body, env)
  const mine = async (who: Person, home: boolean) =>
    expect((await turn(who, 'mine', { home })).status).toBe(200)
  const noDecisions = async () =>
    expect((await turn(w.owner, 'workspace', { decisions: false })).status).toBe(200)
  return {
    ...w,
    env,
    clef,
    say,
    minutesPass,
    read,
    quiet,
    items,
    item,
    decisions,
    marks,
    queued,
    sweep,
    turn,
    mine,
    noDecisions,
  }
}

async function guestOf(tenantId: string): Promise<Person> {
  const user = await createTestUser(db)
  await db.insert(tenantUsers).values({ tenantId, userId: user.id, role: GUEST_ROLE })
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, name: user.name, headers }
}

describe('the trace of a reading', () => {
  it('says that a private conversation was read and what was asked of Clef, never which or what', async () => {
    const w = await world({ OBSERVABILITY_CAPTURE_CONTENT: 'true' })
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    w.clef.says({ promise: ['call them'] })
    await w.say(w.ann, closed, 'I will call them today')
    await w.quiet()
    const { aiSpans } = allTables(db)
    const spans = await db.select().from(aiSpans).where(eq(aiSpans.tenantId, w.tenantId))
    const root = spans.find(one => one.name === `invoke_workflow ${NOTICE_JOB}`)
    const asked = spans.filter(one => one.name === 'decide workers_ai')
    expect(root).toBeDefined()
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.every(one => one.parentSpanId === root?.spanId && one.inputTokens === 100)).toBe(
      true
    )
    expect([root, ...asked].map(one => one?.content)).toEqual(Array(asked.length + 1).fill(null))
    expect(JSON.stringify([root, ...asked])).not.toMatch(new RegExp(`call them|${closed}`))
  })
})

describe('what is read, and who it is for', () => {
  it('R2: a private channel and a direct message are read, and only the right person has a row', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben, w.owner], w.ann)
    const direct = await channel(w.tenantId, 'dm', [w.ann, w.ben])
    w.clef.says({ promise: ['call them'], open: ['the invoice'] })
    const promise = await w.say(w.ann, closed, 'I will call them today')
    const question = await w.say(w.ann, direct, 'Did you send the invoice?')
    await w.quiet()
    expect(await w.items()).toHaveLength(3)
    expect(await w.items()).toEqual(
      expect.arrayContaining([
        w.item(w.ann, 'promise', promise),
        w.item(w.ann, 'waiting', question),
        w.item(w.ben, 'asked', question),
      ])
    )
    expect(await w.decisions()).toEqual([])
    // Nor was it asked for: a private conversation suggests none.
    const asked = w.clef.calls().flatMap(one => Object.keys(one.questions))
    expect(asked.filter(id => id.startsWith('decision'))).toEqual([])
    // Told: the two people, and not the owner who is in the channel too.
    expect(told(w.env, MESSAGING_HOME_ENTITY)).toEqual(ids(w.ann, w.ben))
  })

  it('R2: a question in a channel is asked of whoever it names, and not of who has blocked its author', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben, w.cat, w.owner], w.ann)
    await db
      .insert(messagingBlocks)
      .values({ tenantId: w.tenantId, userId: w.cat.id, blockedUserId: w.ann.id })
    w.clef.says({ open: ['the invoice'] })
    const question = await w.say(
      w.ann,
      closed,
      `<@${w.ben.id}> <@${w.cat.id}> who has the invoice?`
    )
    await w.quiet()
    expect(await w.items()).toHaveLength(2)
    expect(await w.items()).toEqual(
      expect.arrayContaining([w.item(w.ann, 'waiting', question), w.item(w.ben, 'asked', question)])
    )
  })

  it('R3: one call reads a whole stretch, with who said what, and never twice', async () => {
    const w = await world()
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    await w.say(w.ann, open, 'Shall we move it?')
    await w.say(w.ben, open, 'Yes, to Friday')
    await w.say(w.ann, open, 'Fine')
    expect(w.queued()).toHaveLength(1)
    await w.minutesPass(10)
    await w.read()
    expect(w.clef.calls()).toHaveLength(0)
    expect(w.queued()).toHaveLength(1)
    await w.quiet()
    expect(w.clef.lines()).toEqual([
      [`${w.ann.name}: Shall we move it?`, `${w.ben.name}: Yes, to Friday`, `${w.ann.name}: Fine`],
    ])
    await w.quiet()
    await w.sweep()
    await w.read()
    expect(w.clef.calls()).toHaveLength(1)
  })

  it('R3: a busy place is read at once at 50 messages, all of them in one stretch', async () => {
    const w = await world()
    await w.noDecisions()
    const closed = await channel(w.tenantId, 'private', [w.ann], w.ann)
    for (let n = 1; n <= UNREAD_MAX; n++) await w.say(w.ann, closed, `Line ${n}`)
    await w.read()
    const calls = w.clef.calls()
    expect(new Set(calls.map(one => one.state.chat?.length))).toEqual(new Set([UNREAD_MAX]))
    // Two questions a line, at most 64 in a call.
    expect(calls).toHaveLength(2)
    expect((await w.marks())[0]).toMatchObject({ unread: 0, readSeq: UNREAD_MAX })
  }, 30_000)

  it('R3: where nobody wants it, no model is called and it is never read later', async () => {
    const w = await world()
    const open = await channel(w.tenantId, 'public', [w.ann])
    await w.mine(w.ann, false)
    await w.noDecisions()
    w.clef.says({ promise: ['call them'] })
    await w.say(w.ann, open, 'I will call them')
    await w.quiet()
    expect(w.clef.calls()).toHaveLength(0)
    expect((await w.marks())[0]).toMatchObject({ unread: 0, readSeq: 1 })
    await w.mine(w.ann, true)
    await w.say(w.ann, open, 'Hello')
    await w.quiet()
    expect(w.clef.lines()).toEqual([[`${w.ann.name}: Hello`]])
  })

  it('R2: private text goes to Clef alone, with a TypeSafe key set or no Clef at all', async () => {
    const outside = vi.spyOn(globalThis, 'fetch')
    const say = async (w: Awaited<ReturnType<typeof world>>) => {
      const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
      await w.say(w.ann, closed, 'I will call them')
      await w.quiet()
      return w.clef.calls().length
    }
    const keyed = await world({ TYPESAFE_API_KEY: 'ts-key' } as never)
    expect(await say(keyed)).toBe(1)
    const without = await world({
      TYPESAFE_API_KEY: 'ts-key',
      PLATFORM_DECISIONS_ENGINE: 'chat',
    } as never)
    expect(await say(without)).toBe(0)
    expect((await without.marks())[0]?.unread).toBe(0)
    expect(outside).not.toHaveBeenCalled()
  })

  it('R2: a conversation with Echo is never counted nor read', async () => {
    const w = await world()
    const own = await channel(w.tenantId, 'dm', [w.ann])
    await db
      .update(messagingChannels)
      .set({ dmKey: `echo:${w.ann.id}` })
      .where(eq(messagingChannels.id, own))
    const res = await call(
      w.ann,
      'POST',
      url(own),
      { clientId: crypto.randomUUID(), body: 'I will call them' },
      w.env
    )
    expect(res.status).toBe(201)
    expect(await w.marks()).toEqual([])
    // Nor when a job names it.
    await db
      .insert(messagingNoticeReading)
      .values({ tenantId: w.tenantId, channelId: own, placeId: own, unread: 1 })
    await w.minutesPass(45)
    await w.sweep()
    expect(w.queued()).toHaveLength(1)
    await w.read()
    expect(w.clef.calls()).toHaveLength(0)
  })

  it('R2: a guest in the channel gets no row, and may not ask for the switches', async () => {
    const w = await world()
    const guest = await guestOf(w.tenantId)
    const closed = await channel(w.tenantId, 'private', [w.ann, guest], w.ann)
    const direct = await channel(w.tenantId, 'dm', [w.ann, guest])
    w.clef.says({ promise: ['call them'], open: ['the invoice'] })
    await w.say(guest, closed, 'I will call them')
    const question = await w.say(w.ann, direct, 'Where is the invoice?')
    await w.quiet()
    expect(await w.items()).toEqual([w.item(w.ann, 'waiting', question)])
    expect((await call(guest, 'GET', `${API}/noticing`)).status).toBe(403)
    expect((await w.turn(guest, 'mine', { home: true })).status).toBe(403)
    expect((await w.turn(guest, 'workspace', { decisions: true })).status).toBe(403)
  })

  it('R2: an owner or admin learns nothing of a private reading from the background work', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const jobs = async () => {
      const res = await call(w.owner, 'GET', `${API}/background-work`, undefined, w.env)
      return (await json<{ items: { type: string }[] }>(res)).items.filter(
        one => one.type === NOTICE_JOB
      )
    }
    await w.say(w.ann, closed, 'I will call them')
    await w.quiet()
    expect(w.clef.calls()).toHaveLength(1)
    expect(await jobs()).toHaveLength(0)
    await w.say(w.ann, open, 'I will call them')
    await w.quiet()
    expect(await jobs()).toHaveLength(1)
  })
})

describe('decisions', () => {
  it('R3: one is suggested in a public channel, once, with the earlier one it replaces', async () => {
    const w = await world()
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const before = await w.say(w.ann, open, 'Launch is on the 7th')
    const [earlier] = await db
      .insert(messagingDecisions)
      .values({
        tenantId: w.tenantId,
        channelId: open,
        messageId: before.id,
        state: 'recorded',
        decidedAt: new Date(),
      })
      .returning()
    await w.quiet()
    w.clef.says({ decision: ['the 14th'], replaces: 'the 7th' })
    const message = await w.say(w.ben, open, 'We launch on the 14th then')
    await w.quiet()
    const [, suggested] = await w.decisions()
    expect(suggested).toMatchObject({
      messageId: message.id,
      state: 'suggested',
      replacesId: earlier?.id,
      recordedByUserId: null,
    })
    expect(suggested?.decidedAt.getTime()).toBeLessThan(Date.now() - 15 * 60_000)
    expect(told(w.env, messagingDecisionsEntity(open))).toEqual(['everyone'])
  })

  it('R3: a dismissed one stays dismissed, however often it is read', async () => {
    const w = await world()
    const open = await channel(w.tenantId, 'public', [w.ann])
    w.clef.says({ decision: ['the 14th'] })
    const message = await w.say(w.ann, open, 'We launch on the 14th')
    await w.quiet()
    await db.update(messagingDecisions).set({ state: 'dismissed' })
    const edit = { body: 'We launch on the 14th!' }
    expect(
      (await call(w.ann, 'PATCH', url(open, `messages/${message.id}`), edit, w.env)).status
    ).toBe(200)
    await w.quiet()
    expect(await w.decisions()).toMatchObject([{ state: 'dismissed' }])
  })

  it('R5: an owner turns them off: suggestions go, recorded ones stay, and none is made while a call is in flight', async () => {
    const w = await world()
    const open = await channel(w.tenantId, 'public', [w.ann])
    w.clef.says({ decision: ['launch', 'hire'] })
    const kept = await w.say(w.ann, open, 'We launch on the 14th')
    await w.say(w.ann, open, 'We hire two people')
    await w.quiet()
    expect(await w.decisions()).toHaveLength(2)
    await db
      .update(messagingDecisions)
      .set({ state: 'recorded' })
      .where(eq(messagingDecisions.messageId, kept.id))
    expect((await w.turn(w.ann, 'workspace', { decisions: false })).status).toBe(403)
    await w.say(w.ann, open, 'We hire a third')
    w.clef.during(w.noDecisions)
    await w.quiet()
    expect(await w.decisions()).toMatchObject([{ messageId: kept.id, state: 'recorded' }])
  })
})

describe('the switch of a person’s own', () => {
  it('R5: turning Home off deletes what was found for them alone, and nothing more is', async () => {
    const w = await world()
    const direct = await channel(w.tenantId, 'dm', [w.ann, w.ben])
    w.clef.says({ promise: ['call them'], open: ['the invoice'] })
    await w.say(w.ann, direct, 'I will call them')
    const question = await w.say(w.ann, direct, 'Where is the invoice?')
    await w.quiet()
    expect(await w.items()).toHaveLength(3)
    await w.mine(w.ann, false)
    expect(await w.items()).toEqual([w.item(w.ben, 'asked', question)])
    expect(told(w.env, MESSAGING_NOTICING_ENTITY)).toEqual([w.ann.id])
    await w.say(w.ann, direct, 'I will call them again')
    await w.quiet()
    expect(await w.items()).toHaveLength(1)
  })

  it('R5: a call in flight when it is turned off writes nothing for them', async () => {
    const w = await world()
    const direct = await channel(w.tenantId, 'dm', [w.ann, w.ben])
    w.clef.says({ open: ['the invoice'] })
    const question = await w.say(w.ann, direct, 'Where is the invoice?')
    w.clef.during(() => w.mine(w.ann, false))
    await w.quiet()
    expect(w.clef.calls()).toHaveLength(1)
    expect(await w.items()).toEqual([w.item(w.ben, 'asked', question)])
  })

  it('R5: the workspace’s switch deletes everyone’s and reads nothing for Home, whatever they chose', async () => {
    const [w, other] = [await world(), await world()]
    const direct = await channel(w.tenantId, 'dm', [w.ann, w.ben])
    const theirs = await channel(other.tenantId, 'dm', [other.ann, other.ben])
    for (const one of [w, other]) one.clef.says({ open: ['the invoice'] })
    await w.say(w.ann, direct, 'Where is the invoice?')
    await other.say(other.ann, theirs, 'Where is the invoice?')
    for (const one of [w, other]) await one.quiet()
    expect(await w.items()).toHaveLength(2)
    expect((await w.turn(w.ann, 'workspace', { home: false })).status).toBe(403)
    expect(await w.items()).toHaveLength(2)
    expect((await w.turn(w.admin, 'workspace', { home: false })).status).toBe(200)
    expect(await w.items()).toEqual([])
    expect(await other.items()).toHaveLength(2)

    const asked = w.clef.calls().length
    await w.mine(w.ann, true)
    await w.say(w.ann, direct, 'And where is the invoice now?')
    await w.quiet()
    expect(await w.items()).toEqual([])
    // A direct message has nothing else to be read for.
    expect(w.clef.calls()).toHaveLength(asked)
    const page = await json(await call(w.ann, 'GET', `${API}/home`, undefined, w.env))
    expect(page).toMatchObject({ reading: false, readingAllowed: false, waiting: [] })
  })

  it('R5: a call in flight when the workspace turns it off writes nothing', async () => {
    const w = await world()
    const direct = await channel(w.tenantId, 'dm', [w.ann, w.ben])
    w.clef.says({ open: ['the invoice'] })
    await w.say(w.ann, direct, 'Where is the invoice?')
    w.clef.during(async () => void (await w.turn(w.admin, 'workspace', { home: false })))
    await w.quiet()
    expect(w.clef.calls()).toHaveLength(1)
    expect(await w.items()).toEqual([])
  })

  it('R5: everyone reads the switches, each their own, and only owners and admins move the workspace’s', async () => {
    const w = await world()
    const get = async (who: Person): Promise<Noticing> =>
      noticingSchema.parse(await json(await call(who, 'GET', `${API}/noticing`, undefined, w.env)))
    expect(await get(w.ann)).toEqual({
      available: true,
      workspace: {
        home: true,
        decisions: true,
        earlierAnswers: true,
        answerSureness: 'balanced',
        answersADay: 20,
        mayChange: false,
      },
      mine: { home: true, earlierAnswers: true },
    })
    expect((await w.turn(w.admin, 'workspace', { earlierAnswers: false })).status).toBe(200)
    expect((await w.turn(w.ann, 'mine', { earlierAnswers: false })).status).toBe(200)
    await w.mine(w.ann, false)
    expect(await get(w.ann)).toMatchObject({
      workspace: { decisions: true, earlierAnswers: false },
      mine: { home: false, earlierAnswers: false },
    })
    expect((await get(w.owner)).mine).toEqual({ home: true, earlierAnswers: true })
    const other = await world()
    expect((await get(other.owner)).workspace.earlierAnswers).toBe(true)
    // How sure Echo must be: an admin's to set, for this workspace alone, and the switches stay as they were.
    expect((await w.turn(w.ann, 'workspace', { answerSureness: 'eager' })).status).toBe(403)
    expect((await w.turn(w.admin, 'workspace', { answerSureness: 'eager' })).status).toBe(200)
    expect((await get(w.ann)).workspace).toMatchObject({
      answerSureness: 'eager',
      earlierAnswers: false,
    })
    expect((await get(other.owner)).workspace.answerSureness).toBe('balanced')
    expect((await request(`${API}/noticing`, { method: 'GET' })).status).toBe(401)
    // A platform admin on a visit is no member.
    const visitor = await person(w.tenantId, 'support', true)
    const refused = await call(visitor, 'GET', `${API}/noticing`)
    expect(refused.status).toBe(403)
    expect(await json(refused)).toMatchObject({ statusCode: 403, code: 'not_a_member' })
  })
})

describe('what changes later', () => {
  it('R2: a question answered later is settled, and a promise that was kept', async () => {
    const w = await world()
    const direct = await channel(w.tenantId, 'dm', [w.ann, w.ben])
    w.clef.says({ open: ['the invoice'], promise: ['call them'] })
    const question = await w.say(w.ann, direct, 'Where is the invoice?')
    const promise = await w.say(w.ann, direct, 'I will call them')
    await w.quiet()
    w.clef.says({ open: ['the invoice'] })
    await w.say(w.ben, direct, 'Morning')
    await w.quiet()
    expect((await w.items()).some(one => one.settled)).toBe(false)
    w.clef.says({ done: ['call them'] })
    await w.say(w.ben, direct, 'In the shared folder, and thanks for calling them')
    await w.quiet()
    expect(w.clef.lines().at(-1)).toEqual([
      `${w.ann.name}: Where is the invoice?`,
      `${w.ann.name}: I will call them`,
      `${w.ben.name}: In the shared folder, and thanks for calling them`,
    ])
    expect(await w.items()).toEqual(
      expect.arrayContaining([
        w.item(w.ann, 'waiting', question, true),
        w.item(w.ben, 'asked', question, true),
        w.item(w.ann, 'promise', promise, true),
      ])
    )
    // Settled is not asked about again.
    await w.say(w.ben, direct, 'Bye')
    await w.quiet()
    expect(w.clef.lines().at(-1)).toEqual([`${w.ben.name}: Bye`])
  })

  it('R2: an answer in the question’s thread settles it, whichever is read first', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    w.clef.says({ open: ['the invoice'] })
    const first = await w.say(w.ann, closed, 'Where is the invoice?')
    await w.quiet()
    expect(await w.items()).toEqual([w.item(w.ann, 'waiting', first)])
    w.clef.says({})
    await w.say(w.ben, closed, 'In the folder', first.id)
    await w.quiet()
    expect(w.clef.lines().at(-1)?.[0]).toBe(`${w.ann.name}: Where is the invoice?`)
    expect(await w.items()).toEqual([w.item(w.ann, 'waiting', first, true)])

    // The thread first: the channel, read alone, would look as if nobody had answered.
    const second = await w.say(w.ann, closed, 'And who has the invoice from May?')
    await w.say(w.ben, closed, 'Priya', second.id)
    await w.minutesPass(16)
    stubs(w.env).queue.messages.reverse()
    await w.read()
    const [inThread, inChannel] = w.clef.calls().slice(-2)
    expect(inThread?.state.chat).toHaveLength(2)
    expect(Object.keys(inThread?.questions ?? {})).toContain('open_0')
    expect(inChannel?.state.chat).toHaveLength(1)
    expect(Object.keys(inChannel?.questions ?? {})).toEqual(['promise_0'])
    expect((await w.items()).filter(one => one.messageId === second.id)).toEqual([])
  })

  it('R2: a question that has replies is judged with them, also when the channel is read first', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    w.clef.says({})
    const question = await w.say(w.ann, closed, 'Who has the invoice from May?')
    await w.say(w.ben, closed, 'Priya', question.id)
    await w.minutesPass(16)
    await w.read()
    const calls = w.clef.calls()
    const [inChannel, inThread] = [1, 2].map(n => calls.find(c => c.state.chat?.length === n))
    expect(Object.keys(inChannel?.questions ?? {})).toEqual(['promise_0'])
    expect(Object.keys(inThread?.questions ?? {})).toContain('open_0')
    expect(await w.items()).toEqual([])
  })

  it('R2: an edit deletes what was found in it and reads it again; one that is done stays done', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    w.clef.says({ promise: ['I will'] })
    const calls = await w.say(w.ann, closed, 'I will call them')
    const writes = await w.say(w.ann, closed, 'I will write to them')
    await w.quiet()
    await db
      .update(messagingHomeItems)
      .set({ doneAt: new Date() })
      .where(eq(messagingHomeItems.messageId, writes.id))
    for (const [message, body] of [
      [calls, 'Somebody should call them'],
      [writes, 'I will write to them soon'],
    ] as const)
      expect(
        (await call(w.ann, 'PATCH', url(closed, `messages/${message.id}`), { body }, w.env)).status
      ).toBe(200)
    const done = { ...w.item(w.ann, 'promise', writes), done: true }
    expect(await w.items()).toEqual([done])
    await w.quiet()
    expect(w.clef.lines().at(-1)?.[0]).toContain('Somebody should call them')
    expect(await w.items()).toEqual([done])
  })

  it('R2: what is edited or deleted while the call is in flight is not kept as it was', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    w.clef.says({ promise: ['I will'] })
    const message = await w.say(w.ann, closed, 'I will call them')
    const path = url(closed, `messages/${message.id}`)
    w.clef.during(() => call(w.ann, 'PATCH', path, { body: 'Nobody calls them' }, w.env))
    await w.quiet()
    expect(await w.items()).toEqual([])
    expect((await w.marks())[0]?.unread).toBe(1)
    await w.quiet()
    expect(w.clef.lines().at(-1)).toEqual([`${w.ann.name}: Nobody calls them`])
    const next = await w.say(w.ann, closed, 'I will write to them')
    const stays = await w.say(w.ann, closed, 'I will phone')
    w.clef.during(() => call(w.ann, 'DELETE', url(closed, `messages/${next.id}`), undefined, w.env))
    await w.quiet()
    expect(await w.items()).toEqual([w.item(w.ann, 'promise', stays)])
  })

  it('R2: a deleted message takes its rows and its decision with it, done or recorded', async () => {
    const w = await world()
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    w.clef.says({ promise: ['I will'], decision: ['I will'] })
    const message = await w.say(w.ann, open, 'I will move it to the 14th')
    await w.quiet()
    await db.update(messagingHomeItems).set({ doneAt: new Date() })
    await db.update(messagingDecisions).set({ state: 'recorded' })
    expect(await w.items()).toHaveLength(1)
    stubs(w.env).hub.broadcasts.length = 0
    const path = url(open, `messages/${message.id}`)
    expect((await call(w.ann, 'DELETE', path, undefined, w.env)).status).toBeLessThan(300)
    expect(await w.items()).toEqual([])
    expect(await w.decisions()).toEqual([])
    await vi.waitFor(() => {
      expect(told(w.env, MESSAGING_HOME_ENTITY)).toEqual([w.ann.id])
      expect(told(w.env, messagingDecisionsEntity(open))).toEqual(['everyone'])
    })
  })

  it('R2: leaving, or being taken out, takes their rows and nobody else’s', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben, w.cat], w.ann)
    w.clef.says({ promise: ['I will'] })
    const mine = await w.say(w.ann, closed, 'I will call them')
    await w.say(w.ben, closed, 'I will write to them')
    await w.say(w.cat, closed, 'I will wait')
    await w.quiet()
    expect(await w.items()).toHaveLength(3)
    expect((await call(w.ben, 'POST', url(closed, 'leave'), undefined, w.env)).status).toBe(204)
    expect(
      (await call(w.ann, 'DELETE', url(closed, `members/${w.cat.id}`), undefined, w.env)).status
    ).toBe(204)
    expect(await w.items()).toEqual([w.item(w.ann, 'promise', mine)])
  })
})

describe('when it cannot be read', () => {
  it('R3: a failed call leaves it unread, does not loop, and the hourly sweep tries again for three days', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    w.clef.says({ promise: ['I will'] })
    const message = await w.say(w.ann, closed, 'I will call them')
    w.clef.fails(true)
    expect((await w.quiet()).map(one => one.outcome)).toEqual(['ack'])
    expect((await w.marks())[0]).toMatchObject({ unread: 1, readSeq: 0 })
    expect(w.queued()).toHaveLength(0)
    await w.minutesPass(45)
    await w.sweep()
    expect(w.queued()).toHaveLength(1)
    w.clef.fails(false)
    await w.read()
    expect(await w.items()).toEqual([w.item(w.ann, 'promise', message)])
    await w.say(w.ann, closed, 'I will write to them')
    await w.minutesPass(4 * 24 * 60)
    stubs(w.env).queue.messages.length = 0
    await w.sweep()
    expect(w.queued()).toHaveLength(0)
  })

  it('R3: at the day’s cap nothing is asked, and it is left for later', async () => {
    const w = await world({ KNOWLEDGE_TENANT_DAILY_COST_USD: '0.01' } as never)
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    w.clef.costs(10_000_000)
    await w.say(w.ann, closed, 'I will call them')
    await w.quiet()
    expect(w.clef.calls()).toHaveLength(1)
    await w.say(w.ann, closed, 'I will write to them')
    await w.quiet()
    expect(w.clef.calls()).toHaveLength(1)
    expect((await w.marks())[0]?.unread).toBe(1)
    await w.minutesPass(45)
    await w.sweep()
    expect(w.queued()).toHaveLength(0)
  })

  it('R3: two deliveries at once ask once', async () => {
    const w = await world()
    const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    w.clef.says({ promise: ['I will'] })
    await w.say(w.ann, closed, 'I will call them')
    await w.minutesPass(45)
    const [job] = w.queued()
    w.clef.during(async () => {
      stubs(w.env).queue.messages.push(job as never)
      await w.read()
    })
    await w.read()
    expect(w.clef.calls()).toHaveLength(1)
    expect(await w.items()).toHaveLength(1)
  })
})

it('R2: another workspace is neither read nor changed', async () => {
  const [w, other] = [await world(), await world()]
  for (const one of [w, other]) one.clef.says({ promise: ['I will'], decision: ['I will'] })
  const [here, there] = [
    await channel(w.tenantId, 'public', [w.ann]),
    await channel(other.tenantId, 'public', [other.ann]),
  ]
  await w.say(w.ann, here, 'I will call them')
  const theirs = await other.say(other.ann, there, 'I will write to them')
  await w.quiet()
  await other.quiet()
  expect(await w.items()).toHaveLength(1)
  expect(w.clef.lines()).toEqual([[`${w.ann.name}: I will call them`]])
  await w.noDecisions()
  await w.mine(w.ann, false)
  expect(await w.items()).toEqual([])
  expect(await other.items()).toEqual([other.item(other.ann, 'promise', theirs)])
  expect(await other.decisions()).toHaveLength(1)
  const [kept] = await db
    .select()
    .from(messagingNoticeReading)
    .where(
      and(
        eq(messagingNoticeReading.tenantId, w.tenantId),
        eq(messagingNoticeReading.channelId, there)
      )
    )
  expect(kept).toBeUndefined()
})
