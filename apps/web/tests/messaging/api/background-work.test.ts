/** The Agents page: Echo is on it, each person's runs of it stay theirs, and background work names nothing private. */

import { allTables } from '@rocketflare/kit-sdk/db'
import { setTestFeature } from '@rocketflare/kit-testkit/fixtures/auth'
import {
  createTestEnv,
  runQueuedJobs,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { ECHO_AGENT } from '@rocketflare/shared/at-echo/index'
import type { BackgroundWork } from '@rocketflare/shared/background-work/index'
import { INDEX_THREAD_JOB, MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { READ_CHAT_JOB } from '@rocketflare/shared/pause-reading/index'
import { and, eq, like } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const { workspace, person, channel, send, call } = conversation(db)

async function world() {
  const { tenantId } = await workspace()
  const owner = await person(tenantId, 'owner')
  const admin = await person(tenantId, 'admin')
  const member = await person(tenantId)
  const work = async (who: Person) => {
    const res = await call(who, 'GET', '/api/messaging/background-work')
    return { status: res.status, body: (await res.json()) as BackgroundWork }
  }
  /** A message there, and the jobs it queues, run as the queue runs them. */
  const spoken = async (who: Person, channelId: string) => {
    const env = createTestEnv()
    await send(who, channelId, 'Kestrel is paused', undefined, env)
    await runQueuedJobs(env, db, INDEX_THREAD_JOB)
    await runQueuedJobs(env, db, READ_CHAT_JOB)
  }
  return { tenantId, owner, admin, member, work, spoken }
}

describe('background work', () => {
  it('lists what ran for owners and admins, and is closed to members', async () => {
    const w = await world()
    const open = await channel(w.tenantId, 'public', [w.owner, w.member])
    await w.spoken(w.member, open)
    const { aiSpans: spans } = allTables(db)
    await db
      .update(spans)
      .set({ status: 'error' })
      .where(and(eq(spans.tenantId, w.tenantId), like(spans.name, '%index-thread')))
    for (const who of [w.owner, w.admin]) {
      const { body } = await w.work(who)
      expect(body.items.map(one => [one.type, one.failed]).sort()).toEqual([
        ['messaging.index-thread', true],
        ['messaging.read-chat', false],
      ])
      expect(body.items[0]?.about).toMatch(/^#/)
    }
    expect((await w.work(w.member)).status).toBe(403)
  })

  it('never names a private conversation, even to somebody in it', async () => {
    const w = await world()
    await w.spoken(w.owner, await channel(w.tenantId, 'private', [w.owner], w.owner))
    await w.spoken(w.member, await channel(w.tenantId, 'dm', [w.owner, w.member]))
    const { body } = await w.work(w.owner)
    expect(body.items.length).toBeGreaterThanOrEqual(2)
    expect(new Set(body.items.map(one => one.about))).toEqual(new Set([null]))
  })

  it('shows no other workspace’s', async () => {
    const [w, other] = [await world(), await world()]
    await other.spoken(other.owner, await channel(other.tenantId, 'public', [other.owner]))
    expect((await w.work(w.owner)).body.items).toEqual([])
  })

  it('reads a waiting chat at once when an owner or admin asks', async () => {
    const w = await world()
    await setTestFeature(db, 'knowledge-facts', w.tenantId, true, w.owner.id)
    const open = await channel(w.tenantId, 'public', [w.owner, w.member])
    const closed = await channel(w.tenantId, 'private', [w.owner], w.owner)
    await send(w.member, open, 'Kestrel is paused')
    const env = createTestEnv()
    const path = '/api/messaging/background-work/read-now'
    const ask = async (who: Person, channelId: string) =>
      (await call(who, 'POST', path, { channelId, rootId: null }, env)).status
    expect(await ask(w.member, open)).toBe(403)
    expect(await ask(w.owner, closed)).toBe(404)
    expect(await ask((await world()).owner, open)).toBe(404)
    expect((await w.work(w.owner)).body.waiting).toHaveLength(1)
    expect(await ask(w.admin, open)).toBe(202)
    await runQueuedJobs(env, db, READ_CHAT_JOB)
    const { waiting, items } = (await w.work(w.owner)).body
    expect(waiting).toEqual([])
    expect(items.map(one => one.type)).toEqual(['messaging.read-chat'])
    // What it read goes on to be read for facts.
    const queued = stubs(env).queue.messages.map(({ body }) => (body as { type: string }).type)
    expect(queued).toContain('knowledge.extract')
  })

  it('leaves out the look for facts that stops at a conversation', async () => {
    const w = await world()
    await setTestFeature(db, 'knowledge-facts', w.tenantId, true, w.owner.id)
    const open = await channel(w.tenantId, 'public', [w.owner, w.member])
    const env = createTestEnv()
    await send(w.member, open, 'Kestrel is paused', undefined, env)
    await runQueuedJobs(env, db, INDEX_THREAD_JOB)
    await runQueuedJobs(env, db, 'knowledge.extract')
    const { items } = (await w.work(w.owner)).body
    expect(items.map(one => one.type)).toEqual(['messaging.index-thread'])
  })

  it('says which public chats wait to be read, and when', async () => {
    const w = await world()
    await setTestFeature(db, 'knowledge-facts', w.tenantId, true, w.owner.id)
    const open = await channel(w.tenantId, 'public', [w.owner, w.member])
    const closed = await channel(w.tenantId, 'private', [w.owner], w.owner)
    await send(w.member, open, 'Kestrel is paused')
    await send(w.owner, closed, 'Quietly')
    const { waiting } = (await w.work(w.admin)).body
    expect(waiting).toMatchObject([{ channelId: open, unread: 1, thread: false }])
    const inMinutes = (new Date(waiting[0]?.readAt ?? 0).getTime() - Date.now()) / 60_000
    expect(Math.round(inMinutes)).toBe(15)
  })
})

describe('Echo among the agents', () => {
  const keys = async (who: Person) => {
    const res = await call(who, 'GET', '/api/agents')
    return ((await res.json()) as { items: { key: string }[] }).items.map(one => one.key)
  }

  it('is listed for owners and admins alone, who still cannot start it', async () => {
    const w = await world()
    expect(await keys(w.owner)).toContain(ECHO_AGENT)
    expect(await keys(w.admin)).toContain(ECHO_AGENT)
    expect(await keys(w.member)).not.toContain(ECHO_AGENT)
    const start = await call(w.owner, 'POST', '/api/agents/runs', {
      agentKey: ECHO_AGENT,
      input: { channelId: crypto.randomUUID(), messageId: crypto.randomUUID() },
    })
    expect(start.status).toBe(403)
  })

  it('sends phones already installed no way of deciding they do not know', async () => {
    const w = await world()
    const { agentRuns, agentRunDecisions } = allTables(db)
    const [run] = await db
      .insert(agentRuns)
      .values({
        tenantId: w.tenantId,
        agentKey: ECHO_AGENT,
        domain: MESSAGING_ID,
        requestedByUserId: w.owner.id,
        input: {},
        status: 'succeeded',
      })
      .returning({ id: agentRuns.id })
    if (!run) throw new Error('no run')
    await db.insert(agentRunDecisions).values({
      tenantId: w.tenantId,
      runId: run.id,
      key: 'urgent',
      provider: 'workers_ai',
      method: 'clef',
      model: '@cf/cloudflare/clef',
      request: { state: '', questions: { urgent: { type: 'noul', instructions: 'Urgent?' } } },
      answers: { urgent: { type: 'noul', noul: 0.9, confidence: 0.8 } },
      usage: { inputTokens: 1, outputTokens: 0 },
      questionsHash: 'abc',
      latencyMs: 1,
    })
    const res = await call(w.owner, 'GET', `/api/agents/runs/${run.id}`)
    const { decisions } = (await res.json()) as { decisions: unknown[] }
    expect(decisions).toMatchObject([{ method: 'typesafe', provider: 'workers_ai' }])
  })
})
