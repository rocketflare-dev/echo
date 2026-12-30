/**
 * A decision noticed in a message as it is sent (`messaging/server/decisions/noticed.ts`): which messages are looked at and by which model,
 * what is suggested, and what an edit, a deletion, the switch and the day's cap do. How well the model judges is measured by
 * apps/evals/scripts/chat-signals (`decided`).
 */
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { scriptDecisions } from '@rocketflare/kit-testkit/fixtures/ai'
import {
  createTestEnv,
  json,
  runQueuedJobs,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { EARLIER_ANSWER_JOB } from '@rocketflare/shared/answered-before/index'
import { backgroundWorkSchema, jobStepsSchema } from '@rocketflare/shared/background-work/index'
import { messagingDecisionsEntity } from '@rocketflare/shared/decisions/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { messagingChannels, messagingDecisions, messagingMessages } from '@/messaging/db/schema'
import { conversation, type Person, told } from './conversation'

const db = setupTestDatabase()
const { workspace, person, channel, join, send, call, url } = conversation(db)
const API = '/api/messaging'

interface Asked {
  state: {
    new_message?: string
    said_just_before?: string[]
    new_decision?: string
    in_place_of?: string
  }
  questions: Record<string, { type: string; criteria: Record<string, string> }>
}

async function world(settings: Parameters<typeof createTestEnv>[0] = {}) {
  const w = await workspace()
  const env = createTestEnv(settings)
  const { ai } = stubs(env)
  if (!ai) throw new Error('no model to fake')
  const others = ai.respond
  const asked: Asked[] = []
  /** A message with one of these in it is a decision; `replaces` is in the text of the earlier one it takes the place of. */
  const says = { decisions: ['we go with'], replaces: '', until: '', during: async () => {} }
  ai.respond = async (model, inputs) => {
    if (!inputs.questions) return others(model, inputs)
    const { state, questions } = inputs as unknown as Asked
    asked.push({ state, questions })
    await says.during()
    const answers = Object.fromEntries(
      Object.entries(questions).map(([id, { type, criteria }]) => {
        if (type !== 'choice') {
          const yes =
            id === 'decides' && says.decisions.some(one => state.new_message?.includes(one))
          return [id, { type: 'noul', noul: yes ? 0.9 : 0.1 }]
        }
        const wanted = id === 'over' ? says.until : says.replaces
        const chosen = Object.keys(criteria).find(
          key => key !== 'none' && wanted && criteria[key]?.includes(wanted)
        )
        const probabilities = Object.fromEntries(
          Object.keys(criteria).map(key => [key, key === (chosen ?? 'none') ? 1 : 0])
        )
        return [id, { type: 'choice', choice: chosen ?? 'none', probabilities }]
      })
    )
    return { answers, usage: { input_tokens: 100 } }
  }
  const look = () => runQueuedJobs(env, db, EARLIER_ANSWER_JOB)
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben, w.owner], w.ann)
  const say = async (who: Person, body: string, rootId?: string, where = open) => {
    const message = await send(who, where, body, rootId, env)
    await look()
    return message
  }
  const decisions = () =>
    db
      .select()
      .from(messagingDecisions)
      .where(eq(messagingDecisions.tenantId, w.tenantId))
      .orderBy(messagingDecisions.createdAt)
  /** This workspace's alone: other files' tests use the same tables at the same time. */
  const setAll = (state: 'recorded' | 'dismissed') =>
    db.update(messagingDecisions).set({ state }).where(eq(messagingDecisions.tenantId, w.tenantId))
  const turn = async (who: Person, on: boolean) =>
    (await call(who, 'PUT', `${API}/noticing/workspace`, { decisions: on }, env)).status
  const edit = async (who: Person, id: string, body: string) =>
    expect((await call(who, 'PATCH', url(open, `messages/${id}`), { body }, env)).status).toBe(200)
  return { ...w, env, says, asked, look, open, say, decisions, setAll, turn, edit }
}

describe('a decision noticed', () => {
  it('R3: is suggested as the message is sent, with no wait, and everyone is told', async () => {
    const w = await world()
    const message = await w.say(w.ben, 'we go with blue')
    expect(await w.decisions()).toMatchObject([
      { messageId: message.id, state: 'suggested', recordedByUserId: null, replacesId: null },
    ])
    expect(told(w.env, messagingDecisionsEntity(w.open))).toEqual(['everyone'])
    await w.say(w.ben, 'hello there')
    expect(await w.decisions()).toHaveLength(1)
  })

  it('R2: never in a guest’s words, nor judged beside them', async () => {
    const w = await world()
    const gus = await person(w.tenantId, 'member')
    await db
      .update(tenantUsers)
      .set({ role: GUEST_ROLE as 'member' })
      .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, gus.id)))
    await join(w.tenantId, w.open, gus)
    await w.say(gus, 'we go with green')
    expect(await w.decisions()).toEqual([])
    expect(w.asked).toEqual([])
    const message = await w.say(w.ben, 'we go with blue')
    expect(await w.decisions()).toMatchObject([{ messageId: message.id }])
    expect(w.asked[0]?.state.said_just_before).toEqual([])
  })

  it('R3: a question and a decision are asked in one call', async () => {
    const w = await world()
    await w.say(w.ann, 'we could go with blue')
    expect(w.asked.map(one => Object.keys(one.questions))).toEqual([['wants', 'decides']])
  })

  it('R3: in a thread too, judged with what was said before it there', async () => {
    const w = await world()
    await w.say(w.ann, 'lunch, anybody?')
    const root = await w.say(w.ann, 'green or blue?')
    for (const words of ['one moment', 'well, green', 'no, blue'])
      await w.say(w.ben, words, root.id)
    const message = await w.say(w.ann, 'ok we go with that', root.id)
    expect(await w.decisions()).toMatchObject([{ messageId: message.id }])
    // The last call asks when it is over.
    const look = w.asked.at(-2)
    expect(look?.state).toEqual({
      new_message: `${w.ann.name}: ok we go with that`,
      // What the thread is about, and the last of its replies.
      said_just_before: [
        `${w.ann.name}: green or blue?`,
        `${w.ben.name}: well, green`,
        `${w.ben.name}: no, blue`,
      ],
    })
    expect(Object.keys(look?.questions ?? {})).toEqual(['wants', 'decides'])
  })

  it('R3: what a channel said before a pause is not put beside it', async () => {
    const w = await world()
    await w.say(w.ann, 'when is the retreat?')
    await db
      .update(messagingMessages)
      .set({ createdAt: new Date(Date.now() - 60 * 60_000) })
      .where(eq(messagingMessages.tenantId, w.tenantId))
    await w.say(w.ben, 'we go with blue')
    expect(w.asked[1]?.state.said_just_before).toEqual([])
  })

  it('R3: with the earlier one it takes the place of', async () => {
    const w = await world()
    const before = await w.say(w.ann, 'Launch is on the 7th')
    const [earlier] = await db
      .insert(messagingDecisions)
      .values({
        tenantId: w.tenantId,
        channelId: w.open,
        messageId: before.id,
        state: 'recorded',
        decidedAt: new Date(),
      })
      .returning()
    w.says.replaces = 'the 7th'
    await w.say(w.ben, 'we go with the 14th then')
    expect((await w.decisions())[1]).toMatchObject({
      state: 'suggested',
      replacesId: earlier?.id,
    })
  })

  it('R3: with the day after which it is over, where it is for one occasion alone', async () => {
    const w = await world()
    const before = await w.say(w.ann, 'the pub on Friday')
    await db.insert(messagingDecisions).values({
      tenantId: w.tenantId,
      channelId: w.open,
      messageId: before.id,
      state: 'recorded',
      decidedAt: new Date(),
    })
    w.says.replaces = 'the pub'
    w.says.until = 'the day after'
    await w.say(w.ben, 'we go with the Red Lion')
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
    expect((await w.decisions())[1]).toMatchObject({ state: 'suggested', lastDay: tomorrow })
    // What it replaces may be what names the day.
    expect(w.asked.at(-1)?.state.in_place_of).toBe('the pub on Friday')
    w.says.until = ''
    await w.say(w.ben, 'we go with two reviewers')
    expect((await w.decisions())[2]?.lastDay).toBeNull()
  })

  it('R2: never in a private channel or a direct message, nor in one made private meanwhile', async () => {
    const w = await world()
    for (const kind of ['private', 'dm'] as const)
      await w.say(
        w.ann,
        'we go with blue',
        undefined,
        await channel(w.tenantId, kind, [w.ann, w.ben], w.ann)
      )
    expect(w.asked).toEqual([])
    w.says.during = async () => {
      await db
        .update(messagingChannels)
        .set({ kind: 'private' })
        .where(eq(messagingChannels.id, w.open))
    }
    await w.say(w.ann, 'we go with green')
    expect(w.asked.length).toBeGreaterThan(0)
    expect(await w.decisions()).toEqual([])
  })

  it('R2: another workspace gets nothing of it', async () => {
    const [w, other] = [await world(), await world()]
    await w.say(w.ann, 'we go with blue')
    expect(await other.decisions()).toEqual([])
  })
})

describe('what changes later', () => {
  it('R3: an edit takes the suggestion away and is looked at again', async () => {
    const w = await world()
    const message = await w.say(w.ann, 'we go with blue')
    await w.edit(w.ann, message.id, 'shall we take blue?')
    expect(await w.decisions()).toEqual([])
    await w.look()
    expect(await w.decisions()).toEqual([])
    await w.edit(w.ann, message.id, 'we go with green')
    await w.look()
    expect(await w.decisions()).toMatchObject([{ messageId: message.id, state: 'suggested' }])
  })

  it('R3: a dismissed one stays dismissed, however often it is edited', async () => {
    const w = await world()
    const message = await w.say(w.ann, 'we go with blue')
    await w.setAll('dismissed')
    await w.edit(w.ann, message.id, 'we go with blue!')
    await w.look()
    expect(await w.decisions()).toMatchObject([{ state: 'dismissed' }])
  })

  it('R2: a message edited or deleted while the model is asked is not kept as it was', async () => {
    const w = await world()
    w.says.during = async () => {
      w.says.during = async () => {}
      const [last] = await db
        .select()
        .from(messagingMessages)
        .where(eq(messagingMessages.tenantId, w.tenantId))
      await w.edit(w.ann, last?.id ?? '', 'shall we?')
    }
    const message = await w.say(w.ann, 'we go with blue')
    expect(await w.decisions()).toEqual([])
    expect((await call(w.ann, 'DELETE', url(w.open, `messages/${message.id}`))).status).toBe(200)
  })

  it('R2: deleting the message deletes what was recorded of it', async () => {
    const w = await world()
    const message = await w.say(w.ann, 'we go with blue')
    await w.setAll('recorded')
    await call(w.ann, 'DELETE', url(w.open, `messages/${message.id}`), undefined, w.env)
    expect(await w.decisions()).toEqual([])
  })

  it('R5: an owner turns them off: suggestions go, recorded ones stay, and none is made while a call is in flight', async () => {
    const w = await world()
    const kept = await w.say(w.ann, 'we go with blue')
    await w.setAll('recorded')
    await w.say(w.ann, 'we go with two people')
    expect(await w.decisions()).toHaveLength(2)
    expect(await w.turn(w.ann, false)).toBe(403)
    w.says.during = async () => {
      expect(await w.turn(w.owner, false)).toBe(200)
    }
    await w.say(w.ann, 'we go with a third')
    expect(await w.decisions()).toMatchObject([{ messageId: kept.id, state: 'recorded' }])
    const calls = w.asked.length
    await w.say(w.ann, 'we go with a fourth')
    expect(w.asked.slice(calls).flatMap(one => Object.keys(one.questions))).toEqual(['wants'])
  })

  it('R3: at the day’s cap nothing is asked', async () => {
    const w = await world({ KNOWLEDGE_TENANT_DAILY_COST_USD: '0.000001' })
    await w.say(w.ann, 'we go with blue')
    const calls = w.asked.length
    await w.say(w.ann, 'we go with green')
    expect(w.asked).toHaveLength(calls)
  })
})

it('is listed as background work, with its steps and never its words', async () => {
  const w = await world()
  await w.say(w.ann, 'hello there')
  await w.say(w.ann, 'we go with blue')
  const path = `${API}/background-work`
  const { items } = backgroundWorkSchema.parse(await json(await call(w.owner, 'GET', path)))
  const looks = items.filter(one => one.type === EARLIER_ANSWER_JOB)
  expect(looks).toMatchObject([{ decisions: 1, failed: false }])
  const steps = (who: Person) => call(who, 'GET', `${path}/${looks[0]?.id}/steps`)
  const res = await steps(w.owner)
  expect(await res.clone().text()).not.toContain('blue')
  expect(jobStepsSchema.parse(await json(res)).steps).toContainEqual(
    expect.objectContaining({ kind: 'llm', failed: false, inputTokens: 100 })
  )
  expect((await steps(w.ann)).status).toBe(403)
  expect((await steps((await world()).owner)).status).toBe(404)
})

// Last in the file: `scriptDecisions` answers for whatever comes after it.
it('the workspace’s own decision model is asked, and not Clef', async () => {
  const w = await world()
  const ask = vi.fn(() => ({ decides: { type: 'noul' as const, noul: 0.9, confidence: 1 } }))
  scriptDecisions(ask)
  await w.say(w.ann, 'shall we say blue')
  expect(ask).toHaveBeenCalled()
  expect(w.asked).toEqual([])
  expect(await w.decisions()).toMatchObject([{ state: 'suggested' }])
})
