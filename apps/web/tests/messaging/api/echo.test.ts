/**
 * @echo from the message that asks to the reply that answers: the real routes, job, Workflow and
 * settled event, with a scripted model. What its search can reach is `echo-agent.test.ts`'s.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import { FakeChatClient, scriptChatClient } from '@rocketflare/kit-testkit/fixtures/ai'
import { testHost } from '@rocketflare/kit-testkit/fixtures/entry-points'
import {
  createAgentRunWorkflow,
  createExecutionContext,
  createFakeWorkflowStep,
  createTestEnv,
  deliverEvents,
  json,
  type PlatformChatTurn,
  runCron,
  runQueuedJobs,
  scriptPlatformChat,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { ASK_ECHO_JOB, ECHO_AGENT, type EchoOutput } from '@rocketflare/shared/at-echo/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { INDEX_THREAD_JOB, MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { messagingMessages } from '@/messaging/db/schema'
import { ECHO_SAYS } from '@/messaging/server/echo/reply'
import { conversation, type Person } from './conversation'

class AgentRunWorkflow extends createAgentRunWorkflow(testHost) {}

/** No key of the workspace's own: the platform's model answers, unless a test sets one. */
const state: { client: FakeChatClient | null } = { client: null }

const db = setupTestDatabase()
const { workspace, channel, send, leave, call, page, thread, threads, url } = conversation(db)
type Env = ReturnType<typeof createTestEnv>
const tables = () => allTables(db)

const submit = (answer: Partial<EchoOutput> = {}): PlatformChatTurn => ({
  toolCalls: [
    {
      name: 'submit_answer',
      input: { found: true, text: 'It flies on Friday.', sourceIds: [], ...answer },
    },
  ],
})
const search = (query: string): PlatformChatTurn => ({
  toolCalls: [{ name: 'search_messages', input: { query } }],
})

async function world() {
  const w = await workspace()
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
  const secret = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
  const other = await channel(w.tenantId, 'private', [w.ann, w.cat], w.ann)
  const dm = await channel(w.tenantId, 'dm', [w.ann, w.ben], w.ann)
  return { ...w, open, secret, other, dm }
}

const startJobs = (env: Env) => runQueuedJobs(env, db, ASK_ECHO_JOB)

const runsOf = (tenantId: string) => {
  const { agentRuns } = tables()
  return db
    .select()
    .from(agentRuns)
    .where(and(eq(agentRuns.tenantId, tenantId), eq(agentRuns.agentKey, ECHO_AGENT)))
}

/** Each queued run to its end, as the Workflow does it, then the settled event's handlers. */
async function finishRuns(env: Env, tenantId: string, script: PlatformChatTurn[] = [submit()]) {
  const calls = scriptPlatformChat(env, script)
  for (const run of (await runsOf(tenantId)).filter(r => r.status === 'queued')) {
    const { step } = createFakeWorkflowStep()
    await new AgentRunWorkflow(createExecutionContext(), env).run(
      {
        payload: { runId: run.id, tenantId },
        timestamp: new Date(),
        instanceId: run.id,
        workflowName: 'rocketflare-agent-run',
      },
      step as unknown as Parameters<AgentRunWorkflow['run']>[1]
    )
  }
  await deliverEvents(env, db)
  return calls
}

async function answer(env: Env, tenantId: string, script?: PlatformChatTurn[]) {
  await startJobs(env)
  return finishRuns(env, tenantId, script)
}

/** The replies of one thread, as a reader gets them. */
const replies = async (who: Person, channelId: string, rootId: string) =>
  (await thread(who, channelId, rootId)).items
const echoes = async (who: Person, channelId: string, rootId: string) =>
  (await replies(who, channelId, rootId)).filter(m => m.echo)
const onlyEcho = async (who: Person, channelId: string, rootId: string): Promise<Message> => {
  const found = await echoes(who, channelId, rootId)
  expect(found).toHaveLength(1)
  return found[0] as Message
}

/** Ann asks; the reply is waiting and its job queued. */
async function asked(channelOf: 'open' | 'secret' | 'dm' = 'open', env: Env = createTestEnv()) {
  const w = await world()
  const channelId = w[channelOf]
  const question = await send(w.ann, channelId, '<@echo> when does it fly?', undefined, env)
  return { ...w, env, channelId, question }
}

const switchOff = (tenantId: string) =>
  db.insert(tables().domainSettings).values({ tenantId, domain: 'ask-echo', enabled: false })

/** The workspace has spent more today than this env lets its agents spend. */
async function spentEnv(tenantId: string) {
  await db.insert(tables().aiUsage).values({
    tenantId,
    feature: 'test',
    provider: 'workers_ai',
    model: 'test',
    costMicrocents: 1_000_000_000,
    unitCall: true,
  })
  return createTestEnv({ AGENT_TENANT_DAILY_COST_USD: '1' })
}

describe('asking @echo', () => {
  it('R4: mentioning @echo in a channel gets a reply in the thread', async () => {
    const w = await world()
    const env = createTestEnv()
    const fact = await send(w.ben, w.open, 'The zeppelin flies on Friday')
    const question = await send(
      w.ann,
      w.open,
      '<@echo> when does the zeppelin fly?',
      undefined,
      env
    )
    expect(question.thread?.replyCount).toBe(1)

    const waiting = await onlyEcho(w.ann, w.open, question.id)
    expect(waiting).toMatchObject({
      author: null,
      body: '',
      echo: { state: 'thinking', sources: [] },
    })
    expect((await threads(w.ann)).items.map(i => i.root.id)).toEqual([question.id])

    await answer(env, w.tenantId, [search('zeppelin'), submit({ sourceIds: [fact.id] })])
    const reply = await onlyEcho(w.ben, w.open, question.id)
    expect(reply.body).toBe('It flies on Friday.')
    expect(reply.rev).toBeGreaterThan(waiting.rev)
    expect(reply.echo).toEqual({
      state: 'answered',
      sources: [
        {
          id: fact.id,
          channelId: w.open,
          channelName: expect.any(String),
          rootId: null,
          seq: fact.seq,
        },
      ],
    })
    // The channel itself has nothing new: the answer is in the thread.
    expect((await page(w.ann, w.open)).items.map(m => m.id)).toEqual([fact.id, question.id])
  })

  it('R4: the job run twice starts one run, and a retried send saves one reply', async () => {
    const w = await asked()
    const [queued] = stubs(w.env).queue.messages.filter(
      m => (m.body as { type: string }).type === ASK_ECHO_JOB
    )
    await startJobs(w.env)
    await stubs(w.env).queue.send(queued?.body)
    await startJobs(w.env)
    expect(await runsOf(w.tenantId)).toHaveLength(1)

    const again = { clientId: w.question.clientId, body: '<@echo> when does it fly?' }
    await call(w.ann, 'POST', url(w.channelId), again, w.env)
    expect(await echoes(w.ann, w.channelId, w.question.id)).toHaveLength(1)
  })

  it('R5: a private channel other than the one asked in is never given as a source', async () => {
    const w = await world()
    const env = createTestEnv()
    const hidden = await send(w.ann, w.other, 'The zeppelin is BFACT')
    const question = await send(w.ann, w.secret, '<@echo> what about the zeppelin?', undefined, env)
    const calls = await answer(env, w.tenantId, [
      search('zeppelin BFACT'),
      submit({ sourceIds: [hidden.id] }),
    ])
    expect(JSON.stringify(calls.map(c => c.messages.slice(-1)))).not.toContain('The zeppelin is')
    expect((await onlyEcho(w.ann, w.secret, question.id)).echo?.sources).toEqual([])
    const [row] = await db
      .select({ ids: messagingMessages.echoSourceIds })
      .from(messagingMessages)
      .where(eq(messagingMessages.echoQuestionId, question.id))
    expect(row?.ids).toEqual([])
  })

  it('R6: an admin outside a private channel can open neither the answer nor its run', async () => {
    const w = await asked('secret')
    await answer(w.env, w.tenantId)
    const [run] = await runsOf(w.tenantId)
    const path = `/api/agents/runs/${run?.id}`
    expect((await call(w.ann, 'GET', path)).status).toBe(200)
    for (const who of [w.admin, w.owner, w.ben]) {
      const refused = await call(who, 'GET', path)
      expect(refused.status).toBe(404)
      expect(await json(refused)).toMatchObject({ statusCode: 404 })
    }
    const threadPath = url(w.secret, `messages/${w.question.id}/thread`)
    expect((await call(w.admin, 'GET', threadPath)).status).toBe(404)
    const elsewhere = await world()
    expect((await call(elsewhere.ann, 'GET', threadPath)).status).toBe(404)
    expect((await call(elsewhere.ann, 'GET', path)).status).toBe(404)
  })

  it('R7: in a direct message it answers, from that conversation and public channels', async () => {
    const w = await world()
    const env = createTestEnv()
    const here = await send(w.ben, w.dm, 'The zeppelin is DMFACT')
    const open = await send(w.ben, w.open, 'The zeppelin is OPENFACT')
    const hidden = await send(w.ben, w.secret, 'The zeppelin is AFACT')
    const question = await send(w.ann, w.dm, '<@echo> the zeppelin?', undefined, env)
    await answer(env, w.tenantId, [
      search('zeppelin'),
      submit({ sourceIds: [here.id, open.id, hidden.id] }),
    ])
    const reply = await onlyEcho(w.ben, w.dm, question.id)
    expect(reply.echo?.sources.map(s => [s.id, s.channelName === null])).toEqual([
      [here.id, true],
      [open.id, false],
    ])
  })

  it('R12: the answer is the kit’s own agent run, as the person who asked', async () => {
    const w = await asked()
    await startJobs(w.env)
    expect(await runsOf(w.tenantId)).toMatchObject([
      {
        agentKey: ECHO_AGENT,
        domain: MESSAGING_ID,
        requestedByUserId: w.ann.id,
        input: { channelId: w.channelId, messageId: w.question.id },
      },
    ])
  })

  it('R13: with no key of its own a workspace is answered by GLM 5.3 on Workers AI', async () => {
    const w = await asked()
    const calls = await answer(w.env, w.tenantId)
    expect(calls.map(c => c.model)).toEqual(['@cf/zai-org/glm-5.3'])
  })
})

describe('R8: follow-ups', () => {
  async function answered() {
    const w = await asked()
    await answer(w.env, w.tenantId)
    const say = (who: Person, body: string) =>
      send(who, w.open, body, w.question.id, w.env).then(() => echoes(w.ann, w.open, w.question.id))
    return { ...w, say }
  }

  it('R8: the asker is answered again without mentioning it, and two questions both are', async () => {
    const w = await answered()
    expect(await w.say(w.ann, 'and on Saturday?')).toHaveLength(2)
    // Asked again before that one is answered.
    expect(await w.say(w.ann, 'and on Sunday?')).toHaveLength(3)
    await answer(w.env, w.tenantId, [submit({ text: 'Again.' })])
    const all = await echoes(w.ann, w.open, w.question.id)
    expect(all.map(m => m.echo?.state)).toEqual(['answered', 'answered', 'answered'])
    expect(await runsOf(w.tenantId)).toHaveLength(3)
  })

  it('R8: not for someone else, nor after someone else has posted', async () => {
    const w = await answered()
    expect(await w.say(w.ben, 'what about me?')).toHaveLength(1)
    expect(await w.say(w.ann, 'and now?')).toHaveLength(1)
    // A mention asks again, and Ben is then the one it last answered.
    expect(await w.say(w.ben, '<@echo> well?')).toHaveLength(2)
    expect(await w.say(w.ann, 'still me?')).toHaveLength(2)
  })

  it('R8: not for a message that mentions somebody, nor outside a thread it replied in', async () => {
    const w = await answered()
    expect(await w.say(w.ann, `<@${w.ben.id}> see this`)).toHaveLength(1)
    expect(await w.say(w.ann, '<@channel> see this')).toHaveLength(1)
    const plain = await send(w.ann, w.open, 'no question', undefined, w.env)
    await send(w.ann, w.open, 'a reply', plain.id, w.env)
    expect(await echoes(w.ann, w.open, plain.id)).toEqual([])
  })
})

describe('R9 and R10: when it stops', () => {
  it('R9: turned off, a mention gets no reply and starts nothing', async () => {
    const w = await world()
    const env = createTestEnv()
    await switchOff(w.tenantId)
    const question = await send(w.ann, w.open, '<@echo> hello?', undefined, env)
    expect(question.thread).toBeNull()
    expect(await startJobs(env)).toEqual([])
  })

  it('R9: turned off before the run starts, or before it answers, the reply says so', async () => {
    const before = await asked()
    await switchOff(before.tenantId)
    await startJobs(before.env)
    expect(await runsOf(before.tenantId)).toEqual([])
    const first = await onlyEcho(before.ann, before.open, before.question.id)
    expect([first.echo?.state, first.body]).toEqual(['failed', ECHO_SAYS.off])

    const during = await asked()
    await startJobs(during.env)
    await switchOff(during.tenantId)
    await finishRuns(during.env, during.tenantId)
    const second = await onlyEcho(during.ann, during.open, during.question.id)
    expect([second.echo?.state, second.body]).toEqual(['failed', ECHO_SAYS.off])
  })

  it('R10: at the day’s limit the reply says why, and the job is not retried', async () => {
    const w = await asked()
    const spent = await spentEnv(w.tenantId)
    for (const m of stubs(w.env).queue.messages) await stubs(spent).queue.send(m.body)
    expect((await startJobs(spent)).map(j => j.outcome)).toEqual(['ack'])
    const reply = await onlyEcho(w.ann, w.open, w.question.id)
    expect([reply.echo?.state, reply.body]).toEqual(['limit', ECHO_SAYS.limit])
    expect(await runsOf(w.tenantId)).toEqual([])
  })

  it('R10: a limit met while the run is going says why too', async () => {
    const w = await asked()
    await startJobs(w.env)
    const spent = await spentEnv(w.tenantId)
    await finishRuns(spent, w.tenantId)
    const reply = await onlyEcho(w.ann, w.open, w.question.id)
    expect([reply.echo?.state, reply.body]).toEqual(['limit', ECHO_SAYS.limit])
  })
})

describe('a reply never stays thinking', () => {
  const stateOf = async (w: { ann: Person; channelId: string; question: { id: string } }) => {
    const reply = await onlyEcho(w.ann, w.channelId, w.question.id)
    return [reply.echo?.state, reply.body]
  }

  it('fails when the queue refuses the job', async () => {
    const env = createTestEnv()
    stubs(env).queue.send = async () => {
      throw new Error('queue is down')
    }
    const w = await asked('open', env)
    expect(await stateOf(w)).toEqual(['failed', ECHO_SAYS.failed])
  })

  it('fails when the run does', async () => {
    const w = await asked()
    await startJobs(w.env)
    // The model never submits.
    await finishRuns(w.env, w.tenantId, [{ text: 'no tool' }])
    expect(await stateOf(w)).toEqual(['failed', ECHO_SAYS.failed])
  })

  it('posts no answer to someone since removed, or for a deleted question', async () => {
    const removed = await asked('secret')
    await startJobs(removed.env)
    await leave(removed.secret, removed.ann)
    await finishRuns(removed.env, removed.tenantId)
    const [row] = await db
      .select({ body: messagingMessages.body, state: messagingMessages.echoState })
      .from(messagingMessages)
      .where(eq(messagingMessages.echoQuestionId, removed.question.id))
    expect(row?.state).toBe('failed')
    expect(row?.body).not.toContain('Friday')

    const gone = await asked()
    await call(gone.ann, 'DELETE', url(gone.open, `messages/${gone.question.id}`))
    await startJobs(gone.env)
    expect(await runsOf(gone.tenantId)).toEqual([])
    expect(await stateOf(gone)).toEqual(['failed', ECHO_SAYS.unreadable])
  })

  it('is ended by the hourly sweep when nothing else will, only once old', async () => {
    const w = await asked()
    const sweep = () =>
      runCron('16 * * * *', w.env, createExecutionContext(), {
        unit: MESSAGING_ID,
        tasks: ['messaging.end-stale-echo'],
        tenants: [w.tenantId],
      })
    await sweep()
    expect((await stateOf(w))[0]).toBe('thinking')
    await db
      .update(messagingMessages)
      .set({ createdAt: new Date(Date.now() - 3_600_000) })
      .where(eq(messagingMessages.echoQuestionId, w.question.id))
    await sweep()
    expect(await stateOf(w)).toEqual(['failed', ECHO_SAYS.failed])
  })
})

describe('Echo’s message', () => {
  async function answered(channelOf: 'open' | 'secret' = 'open') {
    const w = await asked(channelOf)
    await answer(w.env, w.tenantId)
    const reply = await onlyEcho(w.ann, w.channelId, w.question.id)
    return { ...w, reply, path: url(w.channelId, `messages/${reply.id}`) }
  }

  it('is edited by nobody', async () => {
    const w = await answered()
    for (const who of [w.ann, w.ben, w.owner]) {
      const res = await call(who, 'PATCH', w.path, { body: 'changed' })
      expect(res.status).toBe(403)
    }
  })

  it('is deleted by its asker or, in a public channel, an admin, and by nobody else', async () => {
    const mine = await answered('secret')
    expect((await call(mine.ben, 'DELETE', mine.path)).status).toBe(403)
    expect((await call(mine.admin, 'DELETE', mine.path)).status).toBe(404)
    expect((await call(mine.ann, 'DELETE', mine.path)).status).toBe(200)

    const open = await answered()
    expect((await call(open.ben, 'DELETE', open.path)).status).toBe(403)
    expect((await call(open.admin, 'DELETE', open.path)).status).toBe(200)
  })

  it('takes reactions, and is neither indexed nor found by search', async () => {
    const w = await asked()
    await answer(w.env, w.tenantId, [submit({ text: 'The quetzalcoatlus answer' })])
    const reply = await onlyEcho(w.ann, w.open, w.question.id)
    const reacted = await call(w.ben, 'PUT', url(w.open, `messages/${reply.id}/reactions`), {
      emoji: '👍',
      on: true,
    })
    expect(reacted.status).toBe(200)

    await runQueuedJobs(w.env, db, INDEX_THREAD_JOB)
    const { chunks } = tables()
    const indexed = await db.select().from(chunks).where(eq(chunks.tenantId, w.tenantId))
    expect(JSON.stringify(indexed.map(c => c.text))).not.toContain('quetzalcoatlus')
    const found = await call(w.ann, 'GET', '/api/search?q=quetzalcoatlus')
    expect(await found.text()).not.toContain(reply.id)
  })

  it('shows each reader only the sources still there', async () => {
    const w = await world()
    const env = createTestEnv()
    const fact = await send(w.ben, w.open, 'The zeppelin flies on Friday')
    const question = await send(w.ann, w.open, '<@echo> zeppelin?', undefined, env)
    await answer(env, w.tenantId, [search('zeppelin'), submit({ sourceIds: [fact.id] })])
    expect((await onlyEcho(w.ann, w.open, question.id)).echo?.sources).toHaveLength(1)
    await call(w.ben, 'DELETE', url(w.open, `messages/${fact.id}`))
    expect((await onlyEcho(w.ann, w.open, question.id)).echo?.sources).toEqual([])
  })
})

// Last: `scriptChatClient` holds for the rest of the file.
describe('R12: the workspace’s own model', () => {
  it('R12: a model the workspace set for itself answers instead', async () => {
    const w = await asked()
    state.client = new FakeChatClient(
      [{ toolUses: [{ name: 'submit_answer', input: { found: false, text: 'Nothing found.' } }] }],
      'anthropic_compatible'
    )
    scriptChatClient(() => state.client)
    await answer(w.env, w.tenantId)
    expect((await onlyEcho(w.ann, w.open, w.question.id)).body).toBe('Nothing found.')
    expect(state.client.calls).toHaveLength(1)
  })
})
