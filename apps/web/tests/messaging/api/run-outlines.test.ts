/**
 * Somebody else's Echo run, as an owner or admin sees it (kit edit: `runs/internal/outline.ts` in kit-agents): who asked,
 * when, how it ended, which tools it called and what it cost. Never what was asked, read or answered, nor where.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { withServerPlugins } from '@rocketflare/kit-testkit/fixtures/server-plugins'
import {
  createTestEnv,
  type PlatformChatTurn,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { and, eq } from 'drizzle-orm'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { conversation, type Person } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const { workspace, person, channel, send, call } = conversation(db)
const { startJobs, finishRuns, runsOf } = echoRuns(db)

withServerPlugins([
  {
    shared: { id: 'stand-in', label: 'Stand-in' },
    tools: () => [
      {
        name: 'cal_free',
        description: 'When the person is free.',
        schema: z.object({ day: z.string() }),
        egress: true,
        egressAccepted: 'a test',
        service: 'Team Calendar',
        handler: async () => JSON.stringify({ free: 'zebra-result' }),
      },
    ],
  },
])

const use = (name: string, input: unknown): PlatformChatTurn => ({ toolCalls: [{ name, input }] })

/** Ann asks in a private channel no owner is in. Every word of it that must stay there holds `zebra`. */
async function asked() {
  const w = await workspace()
  const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
  const env = createTestEnv()
  const question = await send(w.ann, closed, '<@echo> zebra-question?', undefined, env)
  await startJobs(env)
  await finishRuns(env, w.tenantId, [
    use('zebra_invented_name', { x: 1 }),
    use('cal_free', { day: 'zebra-input' }),
    submit({ text: 'zebra-answer' }),
  ])
  const [run] = await runsOf(w.tenantId)
  if (!run) throw new Error('no run')
  const get = async (who: Person, path: string) => {
    const res = await call(who, 'GET', `/api/agents${path}`)
    return { status: res.status, text: await res.text() }
  }
  return { ...w, closed, question, run, get }
}

it('lists it for owners and admins with who asked, and for nobody else', async () => {
  const w = await asked()
  for (const who of [w.owner, w.admin]) {
    const { status, text } = await w.get(who, '/runs')
    expect(status).toBe(200)
    expect(JSON.parse(text).items).toMatchObject([
      { id: w.run.id, outline: true, status: 'succeeded', requestedBy: { name: w.ann.name } },
    ])
    expect(text).not.toMatch(new RegExp(`zebra|${w.closed}|${w.question.id}`))
  }
  expect(JSON.parse((await w.get(w.ben, '/runs')).text).items).toEqual([])
  expect((await w.get(w.ben, `/runs/${w.run.id}`)).status).toBe(404)
  const elsewhere = await workspace()
  expect((await w.get(elsewhere.owner, `/runs/${w.run.id}`)).status).toBe(404)
  expect(JSON.parse((await w.get(elsewhere.owner, '/runs')).text).items).toEqual([])
})

it('opens it with its tools, its model and its tokens, and not a word of what was said', async () => {
  const w = await asked()
  for (const path of ['', '?events=0']) {
    const { status, text } = await w.get(w.owner, `/runs/${w.run.id}${path}`)
    expect(status).toBe(200)
    expect(text).not.toMatch(new RegExp(`zebra|${w.closed}|${w.question.id}`))
  }
  const run = JSON.parse((await w.get(w.owner, `/runs/${w.run.id}`)).text)
  const ends = run.events.filter(
    (one: { type: string; data: { kind?: string } }) => one.type === 'tool.end' && !one.data.kind
  )
  expect(ends.map((one: { data: object }) => one.data)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'cal_free', isError: false }),
      expect.objectContaining({ name: 'unknown_tool', isError: true }),
    ])
  )
  expect(run).toMatchObject({ outline: true, input: null, output: null, interrupts: [] })
  expect(run.usage.calls).toBeGreaterThan(0)
})

it('opens no other door to it', async () => {
  const w = await asked()
  const at = `/runs/${w.run.id}`
  for (const path of ['/timeline', '/agui', '/agui/stream'])
    expect((await w.get(w.owner, at + path)).status, path).toBe(404)
  for (const [path, body] of [
    ['/cancel', undefined],
    ['/steering', { text: 'hello' }],
  ] as const)
    expect((await call(w.owner, 'POST', `/api/agents${at}${path}`, body)).status, path).toBe(404)
  // Asking for the runs about one record would say where it was asked.
  const { agentRuns } = allTables(db)
  await db
    .update(agentRuns)
    .set({ subjectType: 'messaging:channel', subjectId: w.closed })
    .where(eq(agentRuns.id, w.run.id))
  const about = await w.get(w.owner, `/runs?subjectType=messaging:channel&subjectId=${w.closed}`)
  expect(about.status).toBe(200)
  expect(JSON.parse(about.text).items).toEqual([])
})

it('is whole for the person who asked, an owner or not', async () => {
  const w = await asked()
  const { text } = await w.get(w.ann, `/runs/${w.run.id}`)
  expect(text).toContain('zebra-answer')
  expect(JSON.parse(text).outline).toBeUndefined()
})

it('is nothing to a platform admin who is only visiting', async () => {
  const w = await asked()
  const visitor = await person(w.tenantId, 'admin')
  await db
    .update(tenantUsers)
    .set({ role: 'support' })
    .where(and(eq(tenantUsers.tenantId, w.tenantId), eq(tenantUsers.userId, visitor.id)))
  expect(JSON.parse((await w.get(visitor, '/runs')).text).items ?? []).toEqual([])
  expect((await w.get(visitor, `/runs/${w.run.id}`)).status).not.toBe(200)
})

it('counts for owners and admins on the Agents page', async () => {
  const w = await asked()
  const runs = async (who: Person) =>
    JSON.parse((await w.get(who, '/stats')).text).items.find(
      (one: { agentKey: string }) => one.agentKey === w.run.agentKey
    )?.runs
  expect(await runs(w.admin)).toBe(1)
  expect(await runs(w.ben)).toBe(0)
})
