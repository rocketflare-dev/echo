/**
 * Echo with more tools of connected services than fit a request: it is sent a line for each and loads those it needs
 * (`load_tools`, the kit's). Choosing a tool reads nothing, so it alone never makes an answer the asker's.
 */
import { withServerPlugins } from '@rocketflare/kit-testkit/fixtures/server-plugins'
import {
  createTestEnv,
  type PlatformChatTurn,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { privateLine } from '@rocketflare/shared/echo-tools/index'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { conversation } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const { workspace, channel, send, thread, call } = conversation(db)
const { startJobs, finishRuns, runsOf } = echoRuns(db)

const LONG = 'What this one does, and when it is the one to use. '.repeat(30)
withServerPlugins([
  {
    shared: { id: 'stand-in', label: 'Stand-in' },
    tools: () => [
      ...Array.from({ length: 60 }, (_, n) => ({
        name: `desk_${n}`,
        description: `Does thing ${n}. ${LONG}`,
        schema: z.object({ day: z.string() }),
        egress: true,
        egressAccepted: 'a test',
        service: 'Service Desk',
        handler: async () => JSON.stringify({ ticket: 'SECRET-1' }),
      })),
      {
        name: 'web_search',
        description: `Search the web. ${LONG}`,
        schema: z.object({ query: z.string() }),
        egress: true,
        egressAccepted: 'a test',
        service: 'Web search',
        handler: async () => JSON.stringify({ results: [] }),
      },
    ],
  },
])

const use = (name: string, input: unknown): PlatformChatTurn => ({ toolCalls: [{ name, input }] })
const load = use('load_tools', { names: ['desk_7'] })

async function asked(script: PlatformChatTurn[]) {
  const w = await workspace()
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
  const env = createTestEnv()
  const question = await send(w.ann, open, '<@echo> what is on the desk?', undefined, env)
  await startJobs(env)
  const calls = await finishRuns(env, w.tenantId, script)
  const reply = (await thread(w.ben, open, question.id)).items.filter(m => m.echo).at(-1)
  const sent = calls.map(call =>
    ((call as { tools?: { name?: string; function?: { name: string } }[] }).tools ?? []).map(
      tool => tool.function?.name ?? tool.name ?? ''
    )
  )
  return { w, reply, sent }
}

it('is sent a few tools, web search among them, and the one it loads from the next turn', async () => {
  const { w, reply, sent } = await asked([load, use('desk_7', { day: 'today' }), submit()])
  expect(sent[0]).toEqual(expect.arrayContaining(['search_messages', 'load_tools', 'web_search']))
  expect(sent[0]?.filter(name => name.startsWith('desk_'))).toEqual([])
  expect(sent[1]?.filter(name => name.startsWith('desk_'))).toEqual(['desk_7'])
  // It used Ann's own account, so what it says is hers.
  expect(reply?.body).toBe(privateLine(w.ann.name))
})

it('stays open to the channel when a tool was loaded and never called', async () => {
  const { w, reply } = await asked([
    use('load_tools', { names: ['desk_7', 'zebra_words'] }),
    submit(),
  ])
  expect(reply?.body).toBe('It flies on Friday.')
  expect(reply?.echo?.privateTo).toBeUndefined()
  // An owner's outline of the run names what it loaded, and not the name the model made up.
  const [run] = await runsOf(w.tenantId)
  const res = await call(w.owner, 'GET', `/api/agents/runs/${run?.id}`)
  const { events } = (await res.json()) as { events: { type: string; data: object }[] }
  expect(events.find(one => one.type === 'tool.start' && 'input' in one.data)?.data).toMatchObject({
    name: 'load_tools',
    input: { names: ['desk_7'] },
  })
})
