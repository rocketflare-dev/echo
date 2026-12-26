/**
 * Echo using connected services as the person asking (`@rocketflare/shared/echo-tools`): who sees an
 * answer that used one, through every way a message is read, and whose approval it waits for. The
 * calendar is a stand-in; the tools of a real AI tool connection are asked for at the end.
 */
import { allTables } from '@rocketflare/kit-sdk/db'
import { withServerPlugins } from '@rocketflare/kit-testkit/fixtures/server-plugins'
import {
  createTestEnv,
  json,
  type PlatformChatTurn,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { echoStepsHintSchema } from '@rocketflare/shared/echo-steps/index'
import { privateLine } from '@rocketflare/shared/echo-tools/index'
import { type Message, messageSchema } from '@rocketflare/shared/messages/index'
import { MESSAGING_ECHO_STEPS_ENTITY } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { messagingMessages } from '@/messaging/db/schema'
import { ECHO_SAYS } from '@/messaging/server/echo/reply'
import { conversation, type Person } from './conversation'
import { echoRuns, search, submit } from './echo-runs'

const db = setupTestDatabase()
const { workspace, channel, send, page, thread, changes, call, url } = conversation(db)
const { startJobs, finishRuns, runsOf } = echoRuns(db)

const SECRET = 'You are free from nine until eleven.'
let booked: unknown[] = []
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
        handler: async () => JSON.stringify({ free: '9-11' }),
      },
      {
        name: 'cal_create',
        description: 'Create an event.',
        schema: z.object({ title: z.string(), with: z.string() }),
        egress: true,
        sideEffects: true,
        requiresApproval: true,
        approvalMessage: 'Create an event on Team Calendar?',
        service: 'Team Calendar',
        handler: async (input: unknown) => {
          booked.push(input)
          return JSON.stringify({ created: true })
        },
      },
    ],
  },
])

const use = (name: string, input: unknown): PlatformChatTurn => ({ toolCalls: [{ name, input }] })
const free = use('cal_free', { day: 'tomorrow' })
const book = use('cal_create', { title: 'Catch up', with: 'priya@example.com' })

type Script = Parameters<typeof finishRuns>[2]

async function world() {
  const w = await workspace()
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben, w.owner, w.admin], w.ann)
  const env = createTestEnv()
  /** Ann asks, in `channelId`, and Echo goes through the script. */
  async function ask(
    script: Script,
    {
      channelId = open,
      rootId,
      whileAsking,
      who = w.ann,
    }: {
      channelId?: string
      rootId?: string
      whileAsking?: (question: Message) => Promise<unknown>
      who?: Person
    } = {}
  ) {
    const question = await send(who, channelId, '<@echo> are we free tomorrow?', rootId, env)
    await startJobs(env)
    const calls = await finishRuns(env, w.tenantId, script, undefined, undefined, async () =>
      whileAsking?.(question)
    )
    return { question, calls, rootId: rootId ?? question.id }
  }
  const replyTo = async (who: Person, rootId: string, channelId = open) => {
    const found = (await thread(who, channelId, rootId)).items.filter(m => m.echo).at(-1)
    if (!found) throw new Error('Echo did not reply')
    return found
  }
  const answer = (who: Person, messageId: string, askId: string, approve = true) =>
    call(who, 'POST', url(open, `messages/${messageId}/answer`), { askId, approve }, env)
  return { ...w, open, env, ask, replyTo, answer }
}
type World = Awaited<ReturnType<typeof world>>
let w: World
beforeEach(async () => {
  booked = []
  w = await world()
})

describe('an answer that used a connected service', () => {
  it('R4: is the asker’s alone in a channel: everyone else, owners included, gets one line', async () => {
    const { rootId } = await w.ask([free, submit({ text: SECRET })])
    const mine = await w.replyTo(w.ann, rootId)
    expect(mine.body).toBe(SECRET)
    expect(mine.echo).toMatchObject({
      state: 'answered',
      services: ['Team Calendar'],
      privateTo: { mine: true },
    })
    for (const other of [w.ben, w.owner, w.admin]) {
      const theirs = await w.replyTo(other, rootId)
      expect(theirs.body).toBe(privateLine(w.ann.name))
      expect(theirs.echo).toEqual({
        state: 'answered',
        sources: [],
        privateTo: { mine: false, name: w.ann.name },
      })
      const everything = [
        await thread(other, w.open, rootId),
        await page(other, w.open),
        await changes(other, w.open, 0),
      ]
      expect(JSON.stringify(everything)).not.toContain(SECRET)
      expect(JSON.stringify(everything)).not.toContain('Team Calendar')
    }
  })

  it('R4: is private by what ran, not by what the model says', async () => {
    const { rootId } = await w.ask([
      free,
      {
        toolCalls: [
          { name: 'submit_answer', input: { found: true, text: SECRET, private: false } },
        ],
      },
    ])
    expect((await w.replyTo(w.ben, rootId)).body).not.toContain(SECRET)
  })

  it('stays public, and takes no more turns, when only messages were searched', async () => {
    const { rootId, calls } = await w.ask([search('friday'), submit()])
    const theirs = await w.replyTo(w.ben, rootId)
    expect(theirs.body).toBe('It flies on Friday.')
    expect(theirs.echo?.privateTo).toBeUndefined()
    expect(calls).toHaveLength(2)
  })

  it('is not private in Ask Echo, where nobody else reads', async () => {
    const made = await call(w.ann, 'POST', '/api/messaging/direct-messages/echo')
    const { id } = (await json(made)) as { id: string }
    const { rootId } = await w.ask([free, submit({ text: SECRET })], { channelId: id })
    const mine = await w.replyTo(w.ann, rootId, id)
    expect(mine.body).toBe(SECRET)
    expect(mine.echo?.privateTo).toBeUndefined()
    expect(mine.echo?.services).toEqual(['Team Calendar'])
  })

  it('R4: is not given to Echo when somebody else asks, and keeps the asker’s follow-up private', async () => {
    const { rootId } = await w.ask([free, submit({ text: SECRET })])
    const bens = await w.ask([submit()], { rootId, who: w.ben })
    expect(JSON.stringify(bens.calls)).not.toContain(SECRET)
    const anns = await w.ask([submit({ text: 'As I said, nine.' })], { rootId })
    expect(JSON.stringify(anns.calls)).toContain(SECRET)
    expect((await w.replyTo(w.ann, rootId)).body).toBe('As I said, nine.')
    expect((await w.replyTo(w.ben, rootId)).body).toBe(privateLine(w.ann.name))
  })

  it('R4: its words are not shown where a question is about it', async () => {
    const { rootId } = await w.ask([free, submit({ text: SECRET })])
    const reply = await w.replyTo(w.ann, rootId)
    const sent = await call(w.ann, 'POST', url(w.open), {
      clientId: crypto.randomUUID(),
      body: '<@echo> why?',
      rootId,
      aboutId: reply.id,
    })
    expect(JSON.stringify(await json(sent))).toContain(SECRET)
    expect(JSON.stringify(await thread(w.ben, w.open, rootId))).not.toContain(SECRET)
  })
})

describe('R3: a tool that needs approval', () => {
  it('asks the asker alone, runs once they approve, and answers', async () => {
    const seen: Record<string, unknown> = {}
    const { rootId } = await w.ask([book, submit({ text: 'Booked for nine.' })], {
      whileAsking: async question => {
        const mine = await w.replyTo(w.ann, question.id)
        const ask = mine.echo?.ask
        seen.state = mine.echo?.state
        seen.ask = ask
        const others = JSON.stringify(await thread(w.ben, w.open, question.id))
        seen.leaked = /priya@example.com|Create an event/.test(others)
        seen.byOthers = []
        for (const other of [w.ben, w.owner, w.admin])
          (seen.byOthers as number[]).push((await w.answer(other, mine.id, ask?.id ?? '')).status)
        seen.before = booked.length
        const answered = await w.answer(w.ann, mine.id, ask?.id ?? '')
        seen.after = messageSchema.parse(await json(answered)).echo?.state
        seen.twice = (await w.answer(w.ann, mine.id, ask?.id ?? '')).status
      },
    })
    expect(seen).toMatchObject({
      state: 'asking',
      ask: {
        question: 'Create an event on Team Calendar?',
        details: [
          { name: 'title', value: 'Catch up' },
          { name: 'with', value: 'priya@example.com' },
        ],
      },
      leaked: false,
      byOthers: [404, 404, 404],
      before: 0,
      after: 'thinking',
      twice: 409,
    })
    expect(booked).toEqual([{ title: 'Catch up', with: 'priya@example.com' }])
    expect((await w.replyTo(w.ann, rootId)).body).toBe('Booked for nine.')
    expect((await w.replyTo(w.ben, rootId)).body).toBe(privateLine(w.ann.name))
  })

  it('does not run when they decline, and Echo says so', async () => {
    const { rootId } = await w.ask([book, submit({ text: 'Nothing was booked.' })], {
      whileAsking: async question => {
        const mine = await w.replyTo(w.ann, question.id)
        await w.answer(w.ann, mine.id, mine.echo?.ask?.id ?? '', false)
      },
    })
    expect(booked).toEqual([])
    expect((await w.replyTo(w.ann, rootId)).body).toBe('Nothing was booked.')
  })

  it('is out of reach of another workspace', async () => {
    const other = await world()
    let status = 0
    await w.ask([book, submit()], {
      whileAsking: async question => {
        const mine = await w.replyTo(w.ann, question.id)
        status = (await w.answer(other.owner, mine.id, mine.echo?.ask?.id ?? '')).status
        await w.answer(w.ann, mine.id, mine.echo?.ask?.id ?? '', false)
      },
    })
    expect(status).toBe(404)
  })
})

describe('while Echo works', () => {
  /** What was sent live about its steps, and to whom. */
  const told = () =>
    stubs(w.env).hub.broadcasts.flatMap(({ args }) => {
      const event = args.at(-1) as { payload?: { entity?: string } }
      return event.payload?.entity === MESSAGING_ECHO_STEPS_ENTITY
        ? [{ to: JSON.stringify(args.slice(0, -1)), ...echoStepsHintSchema.parse(event.payload) }]
        : []
    })

  it('takes as many steps as it needs, and shows each to the asker alone', async () => {
    const searches = Array.from({ length: 9 }, (_, i) => search(`word ${i + 1}`))
    const { rootId, calls } = await w.ask([...searches, free, submit()])
    expect(calls).toHaveLength(11)
    const mine = await w.replyTo(w.ann, rootId)
    const sent = told()
    expect(sent.length).toBe(20)
    expect(sent.every(one => one.messageId === mine.id && one.steps.length <= 3)).toBe(true)
    expect(sent.every(one => one.to.includes(w.ann.id))).toBe(true)
    for (const other of [w.ben, w.owner, w.admin])
      expect(sent.some(one => one.to.includes(other.id))).toBe(false)
    expect(sent[0]?.steps).toEqual([{ n: 1, text: 'Searching messages for “word 1”', done: false }])
    expect(sent.at(-1)?.steps.at(-1)).toEqual({
      n: 10,
      text: 'Team Calendar: cal free',
      done: true,
    })
  })

  const stop = (who: Person, messageId: string) =>
    call(who, 'POST', url(w.open, `messages/${messageId}/stop`), {}, w.env)

  it('stops for the asker alone, and cancels the run', async () => {
    const other = await workspace()
    const question = await send(w.ann, w.open, '<@echo> are we free?', undefined, w.env)
    await startJobs(w.env)
    const seen: unknown[] = []
    const calls = await finishRuns(w.env, w.tenantId, [free, submit()], undefined, async () => {
      const mine = await w.replyTo(w.ann, question.id)
      seen.push(mine.echo?.mayStop, (await w.replyTo(w.ben, question.id)).echo?.mayStop)
      for (const who of [w.ben, w.owner, w.admin, other.owner])
        seen.push((await stop(who, mine.id)).status)
      seen.push((await stop(w.ann, question.id)).status)
      const stopped = messageSchema.parse(await json(await stop(w.ann, mine.id)))
      seen.push(stopped.echo?.state, stopped.echo?.mayStop)
    })
    expect(seen).toEqual([true, undefined, 404, 404, 404, 404, 404, 'failed', undefined])
    expect(calls.length).toBeLessThan(2)
    expect((await runsOf(w.tenantId)).map(run => run.status)).toEqual(['cancelled'])
    const reply = await w.replyTo(w.ann, question.id)
    expect(reply.body).toBe(ECHO_SAYS.stopped)
    // Again, or too late: it stays as it ended.
    expect((await stop(w.ann, reply.id)).status).toBe(200)
    expect((await w.replyTo(w.ann, question.id)).body).toBe(ECHO_SAYS.stopped)
  })
})

describe('what Echo is given', () => {
  it('R3: who asks, their time, and people by name, of this workspace only', async () => {
    const other = await workspace()
    const { calls } = await w.ask([
      use('find_people', { name: '%' }),
      use('find_people', { name: '@' }),
      submit(),
    ])
    const heard = JSON.stringify(calls)
    const { users } = allTables(db)
    const emailOf = async (who: Person) =>
      (await db.select({ email: users.email }).from(users).where(eq(users.id, who.id)))[0]?.email
    expect(heard).toContain('what time it is for them')
    expect(heard).toContain(await emailOf(w.ann))
    expect(heard).toContain(await emailOf(w.ben))
    expect(heard).not.toContain(await emailOf(other.ann))
  })

  it('takes the sender’s time zone, and an unknown one is UTC', async () => {
    for (const [timeZone, says] of [
      ['Asia/Tokyo', 'Asia/Tokyo'],
      ['Nowhere/Land', 'UTC'],
    ]) {
      const sent = await call(
        w.ann,
        'POST',
        url(w.open),
        { clientId: crypto.randomUUID(), body: '<@echo> when?', timeZone },
        w.env
      )
      expect(sent.status).toBe(201)
      await startJobs(w.env)
      const calls = await finishRuns(w.env, w.tenantId)
      expect(JSON.stringify(calls)).toContain(`\\"timeZone\\":\\"${says}\\"`)
    }
  })

  it('R1: the tools of an AI tool connection an admin added, and not the kit’s document search', async () => {
    const tables = allTables(db)
    await db
      .insert(tables.integrationOrgSettings)
      .values({ tenantId: w.tenantId, mcpServers: 'any' })
    await db.insert(tables.integrationMcpServers).values({
      tenantId: w.tenantId,
      slug: 'tracker',
      title: 'Issue Tracker',
      url: 'https://tracker.example.com/mcp',
      auth: { kind: 'none' },
      tools: [
        {
          name: 'find_issue',
          title: null,
          description: 'Find an issue.',
          inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
          readOnlyHint: true,
        },
      ],
      toolsFetchedAt: new Date(),
    } as never)
    const { calls, rootId } = await w.ask([use('tracker_find_issue', { q: 'x' }), submit()])
    const offered = JSON.stringify(calls[0]?.tools)
    expect(offered).toContain('tracker_find_issue')
    expect(offered).not.toMatch(/search_knowledge|get_document|list_documents|lookup_facts/)
    const mine = await w.replyTo(w.ann, rootId)
    // Nobody has connected it: not used, and told where to, not of a button there is none of here.
    expect(mine.echo?.privateTo?.mine).toBe(true)
    expect(mine.echo?.services).toBeUndefined()
    expect(JSON.stringify(calls)).toContain('Issue Tracker has no account connected')
    expect(JSON.stringify(calls)).not.toContain('Connect button')
  })
})

it('a private message cannot lose its person: the database keeps no key that would clear it', async () => {
  const { rootId } = await w.ask([free, submit({ text: SECRET })])
  const { users } = allTables(db)
  await db.delete(users).where(eq(users.id, w.ann.id))
  const [row] = await db
    .select({ to: messagingMessages.privateToUserId })
    .from(messagingMessages)
    .where(and(eq(messagingMessages.tenantId, w.tenantId), eq(messagingMessages.body, SECRET)))
  expect(row?.to ?? w.ann.id).toBe(w.ann.id)
  expect(JSON.stringify(await thread(w.ben, w.open, rootId))).not.toContain(SECRET)
})
