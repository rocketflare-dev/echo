/**
 * Ask Echo: the chat, asked as each person, with the platform model scripted to call the tools. What
 * the model is handed is what an answer can hold.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import {
  aguiFrames,
  createTestEnv,
  json,
  request,
  scriptPlatformChat,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import {
  ASK_ECHO_SEARCH_TOOL,
  type AskEchoSearchOutput,
  askEchoSearchOutputSchema,
} from '@rocketflare/shared/ask-echo/index'
import { messageHref } from '@rocketflare/shared/search/index'
import { describe, expect, it } from 'vitest'
import { conversation, ids, type Person } from '../../messaging/api/conversation'

const db = setupTestDatabase()
const { person, workspace, channel, call, send } = conversation(db)
type Env = ReturnType<typeof createTestEnv>

/** A word no other test, and no generated name, has. */
const word = () => `zq${crypto.randomUUID().replaceAll('-', '').replace(/\d/g, 'x')}`

const post = (who: Person, env: Env, path: string, body?: unknown) =>
  request(path, { method: 'POST', headers: who.headers }, { env, json: body })

async function newChat(who: Person, env: Env) {
  const res = await post(who, env, '/api/chat/conversations')
  expect(res.status, await res.clone().text()).toBe(201)
  return (await json(res)) as { id: string; provider: string; model: string }
}

/** One question, in which the model calls `tools`: what each call answered, and what it was sent. */
async function ask(who: Person, tools: { name: string; input: unknown }[]) {
  const env = createTestEnv()
  const calls = scriptPlatformChat(env, [
    { toolCalls: tools.map((tool, i) => ({ id: `call-${i}`, ...tool })) },
    { text: 'done' },
  ])
  const { id } = await newChat(who, env)
  const res = await post(who, env, `/api/chat/conversations/${id}/messages`, { content: 'well?' })
  const results = (await aguiFrames(res)).flatMap(f =>
    f.type === 'TOOL_CALL_RESULT' ? [String(f.content)] : []
  )
  expect(results).toHaveLength(tools.length)
  return { results, calls }
}

async function search(who: Person, query: string): Promise<AskEchoSearchOutput['messages']> {
  const { results } = await ask(who, [{ name: ASK_ECHO_SEARCH_TOOL, input: { query } }])
  return askEchoSearchOutputSchema.parse(JSON.parse(results[0] ?? '')).messages
}

/** A workspace with a private channel of Ann's and Cat's, a direct message and a public channel. */
async function talking() {
  const w = await workspace()
  const secret = await channel(w.tenantId, 'private', [w.ann, w.cat], w.ann)
  const dm = await channel(w.tenantId, 'dm', [w.ann, w.cat])
  const open = await channel(w.tenantId, 'public', [w.ann], w.ann)
  const said = word()
  const messages = {
    secret: await send(w.ann, secret, `${said} in private`),
    dm: await send(w.ann, dm, `${said} in a direct message`),
    open: await send(w.ann, open, `${said} in public`),
  }
  const hrefs = {
    secret: messageHref(messages.secret),
    dm: messageHref(messages.dm),
    open: messageHref(messages.open),
  }
  return { ...w, secret, dm, open, said, hrefs }
}

const found = async (who: Person, query: string) =>
  (await search(who, query)).map(m => m.href).sort()

describe('Ask Echo', () => {
  it('R1: hands the model each message with a link to it, and tells it to link them', async () => {
    const w = await talking()
    const { results, calls } = await ask(w.ann, [
      { name: ASK_ECHO_SEARCH_TOOL, input: { query: w.said } },
    ])
    const { messages } = askEchoSearchOutputSchema.parse(JSON.parse(results[0] ?? ''))
    expect(messages.map(m => m.href).sort()).toEqual(Object.values(w.hrefs).sort())
    const open = messages.find(m => m.href === w.hrefs.open)
    expect(open).toMatchObject({ author: w.ann.name, text: `${w.said} in public` })
    expect(open?.channel).toEqual(expect.any(String))
    expect(messages.find(m => m.href === w.hrefs.dm)?.channel).toBeNull()

    const sent = JSON.stringify(calls[0]?.messages)
    expect(sent).toContain('Ask Echo')
    expect(sent).toContain('always call')
    expect(sent).toContain('Link each message you used')
    expect(JSON.stringify(calls[0]?.tools)).toContain(ASK_ECHO_SEARCH_TOOL)
  })

  it('R2: hands the model nothing for a made-up name, and tells it to say so', async () => {
    const w = await talking()
    const { results, calls } = await ask(w.ann, [
      { name: ASK_ECHO_SEARCH_TOOL, input: { query: `Project ${word()}` } },
    ])
    expect(JSON.parse(results[0] ?? '')).toEqual({ messages: [] })
    expect(JSON.stringify(calls[0]?.messages)).toContain('say plainly that you found nothing')
  })

  it('R3: a private channel and a direct message are found by their members alone', async () => {
    const w = await talking()
    const all = Object.values(w.hrefs).sort()
    expect(await found(w.ann, w.said)).toEqual(all)
    expect(await found(w.cat, w.said)).toEqual(all)
    expect(await found(w.ben, w.said)).toEqual([w.hrefs.open])
  })

  it('R3: the outsider, an admin and an owner get nothing from it through any chat tool', async () => {
    const w = await talking()
    const platformAdmin = await person(w.tenantId, 'member', true)
    for (const who of [w.ben, w.admin, w.owner, platformAdmin]) {
      const { results, calls } = await ask(who, [
        { name: ASK_ECHO_SEARCH_TOOL, input: { query: w.said } },
        { name: 'search_knowledge', input: { query: w.said } },
        { name: 'list_documents', input: {} },
      ])
      const all = results.join('\n')
      expect(all).not.toContain('in private')
      expect(all).not.toContain('in a direct message')
      expect(all).not.toContain(w.secret)
      expect(all).not.toContain(w.dm)
      // Every tool the chat offers is one of these: a new one must be asked here too.
      type Offered = { function?: { name: string }; name?: string }
      const tools = (calls[0]?.tools ?? []) as Offered[]
      const offered = tools.map(t => t.function?.name ?? t.name)
      expect(offered.sort()).toEqual(
        ['get_document', 'list_documents', ASK_ECHO_SEARCH_TOOL, 'search_knowledge'].sort()
      )
    }
  })

  it('R3: someone removed from the channel finds nothing from it at once', async () => {
    const w = await talking()
    const gone = await call(
      w.ann,
      'DELETE',
      `/api/messaging/channels/${w.secret}/members/${w.cat.id}`
    )
    expect(gone.status).toBeLessThan(300)
    expect(await found(w.cat, w.said)).toEqual([w.hrefs.dm, w.hrefs.open].sort())
  })

  it('finds nothing from another workspace, and needs a session', async () => {
    const w = await talking()
    const elsewhere = await workspace()
    expect(ids(elsewhere.ann)).not.toEqual(ids(w.ann))
    expect(await search(elsewhere.ann, w.said)).toEqual([])
    const res = await request('/api/chat/conversations')
    expect(res.status).toBe(401)
    expect(await json(res)).toMatchObject({ statusCode: 401 })
  })

  it('R12: a workspace with no AI settings answers on Workers AI, with no key', async () => {
    const w = await workspace()
    expect(await newChat(w.ann, createTestEnv())).toMatchObject({ provider: 'workers_ai' })
  })

  it('R10: at the day’s $10 it answers 429 and says why, for that organisation alone', async () => {
    const w = await workspace()
    const other = await workspace()
    const env = createTestEnv({ CHAT_TENANT_DAILY_COST_USD: '10' })
    scriptPlatformChat(env, [{ text: 'done' }])
    const spent = await newChat(w.ann, env)
    const free = await newChat(other.ann, env)
    await db.insert(allTables(db).aiUsage).values({
      tenantId: w.tenantId,
      userId: w.ben.id,
      feature: 'chat',
      provider: 'workers_ai',
      model: spent.model,
      costMicrocents: 1_000_000_000,
    })
    const say = (who: Person, id: string) =>
      post(who, env, `/api/chat/conversations/${id}/messages`, { content: 'hi' })
    const refused = await say(w.ann, spent.id)
    expect(refused.status).toBe(429)
    expect(await json(refused)).toMatchObject({
      code: 'ai_budget_exceeded',
      error: expect.stringContaining('reached its cap'),
    })
    expect((await say(other.ann, free.id)).status).toBe(200)
  })
})
