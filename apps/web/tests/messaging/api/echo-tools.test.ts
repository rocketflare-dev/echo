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
import { ECHO_AGENT } from '@rocketflare/shared/at-echo/index'
import { echoStepsHintSchema } from '@rocketflare/shared/echo-steps/index'
import {
  echoAlwaysListSchema,
  OWN_ADDRESS_WHY,
  privateLine,
} from '@rocketflare/shared/echo-tools/index'
import { type Message, messageSchema } from '@rocketflare/shared/messages/index'
import { MESSAGING_ECHO_STEPS_ENTITY } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
        name: 'web_search',
        description: 'Search the web.',
        schema: z.object({ query: z.string() }),
        egress: true,
        egressAccepted: 'a test',
        handler: async () => JSON.stringify({ results: [] }),
      },
      {
        name: 'fetch_page',
        description: 'A service whose tool is named like the web’s own.',
        schema: z.object({ url: z.string() }),
        egress: true,
        egressAccepted: 'a test',
        service: 'Page Keeper',
        handler: async () => JSON.stringify({ page: SECRET }),
      },
      {
        name: 'open_page',
        description: 'Opens a page.',
        schema: z.object({ url: z.string() }),
        egress: true,
        egressGuard: { urlInput: 'url', urlFrom: ['user'] },
        handler: async () => JSON.stringify({ page: 'A page' }),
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
      env: its = env,
    }: {
      channelId?: string
      rootId?: string
      whileAsking?: (question: Message) => Promise<unknown>
      who?: Person
      env?: typeof env
    } = {}
  ) {
    const question = await send(who, channelId, '<@echo> are we free tomorrow?', rootId, its)
    await startJobs(its)
    const calls = await finishRuns(its, w.tenantId, script, undefined, undefined, async () =>
      whileAsking?.(question)
    )
    return { question, calls, rootId: rootId ?? question.id }
  }
  const replyTo = async (who: Person, rootId: string, channelId = open) => {
    const found = (await thread(who, channelId, rootId)).items.filter(m => m.echo).at(-1)
    if (!found) throw new Error('Echo did not reply')
    return found
  }
  const answer = (
    who: Person,
    messageId: string,
    askId: string,
    approve = true,
    always?: boolean
  ) => call(who, 'POST', url(open, `messages/${messageId}/answer`), { askId, approve, always }, env)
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

  it('is open to the channel when it looked up a name, as from the web (`echo-web.test.ts`)', async () => {
    const { rootId } = await w.ask([use('find_people', { name: 'Ben' }), submit()])
    const theirs = await w.replyTo(w.ben, rootId)
    expect(theirs.body).toBe('It flies on Friday.')
    expect(theirs.echo?.privateTo).toBeUndefined()
  })

  it('is private when that was only part of it, or another tool has the web’s name', async () => {
    const both = await w.ask([use('find_people', { name: 'Ben' }), free, submit({ text: SECRET })])
    expect((await w.replyTo(w.ben, both.rootId)).body).toBe(privateLine(w.ann.name))
    for (const named of [
      use('web_search', { query: 'news' }),
      use('fetch_page', { url: 'https://example.com' }),
    ]) {
      const { rootId } = await w.ask([named, submit({ text: SECRET })])
      expect((await w.replyTo(w.ben, rootId)).body).toBe(privateLine(w.ann.name))
    }
  })

  it('is shown to the channel by its asker alone', async () => {
    const { rootId } = await w.ask([free, submit({ text: SECRET })])
    const { id } = await w.replyTo(w.ann, rootId)
    const show = (who: Person) => call(who, 'POST', url(w.open, `messages/${id}/show`), {}, w.env)
    for (const other of [w.ben, w.owner, w.admin]) expect((await show(other)).status).toBe(404)
    expect((await w.replyTo(w.ben, rootId)).body).toBe(privateLine(w.ann.name))

    const { rev } = await w.replyTo(w.ann, rootId)
    const shown = messageSchema.parse(await json(await show(w.ann)))
    expect(shown.echo?.privateTo).toBeUndefined()
    const theirs = await w.replyTo(w.ben, rootId)
    expect(theirs).toMatchObject({ body: SECRET, echo: { services: ['Team Calendar'] } })
    expect(theirs.echo?.privateTo).toBeUndefined()
    // An open tab hears of it, and there is no second time.
    expect(JSON.stringify(await changes(w.ben, w.open, rev))).toContain(SECRET)
    expect((await show(w.ann)).status).toBe(404)

    const elsewhere = await world()
    expect((await call(elsewhere.ann, 'POST', url(w.open, `messages/${id}/show`), {})).status).toBe(
      404
    )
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

  it('nudges the count of what waits when it asks and when it is answered, not at each step', async () => {
    const nudged = (entity: string) =>
      stubs(w.env).hub.broadcasts.filter(({ args }) => JSON.stringify(args).includes(`"${entity}"`))
        .length
    await w.ask([search('friday'), submit()])
    expect(nudged('agent-run')).toBeGreaterThan(2)
    expect(nudged('agent-interrupt')).toBe(0)
    let asked = 0
    await w.ask([book, submit()], {
      whileAsking: async question => {
        asked = nudged('agent-interrupt')
        const mine = await w.replyTo(w.ann, question.id)
        await w.answer(w.ann, mine.id, mine.echo?.ask?.id ?? '')
      },
    })
    expect(asked).toBe(1)
    expect(nudged('agent-interrupt')).toBe(2)
  })

  it('is told of with a link to its thread, also for a question asked within one', async () => {
    const { notifications } = allTables(db)
    const { rootId } = await w.ask([submit()])
    await w.ask([book, submit()], {
      rootId,
      whileAsking: async question => {
        const mine = await w.replyTo(w.ann, rootId)
        await w.answer(w.ann, mine.id, mine.echo?.ask?.id ?? '')
        expect(question.id).not.toBe(rootId)
      },
    })
    const told = await db.select().from(notifications).where(eq(notifications.tenantId, w.tenantId))
    expect(told.map(({ userId, data }) => [userId, (data as { link?: string }).link])).toEqual([
      [w.ann.id, `/channels/${w.open}?thread=${rootId}`],
    ])
  })

  it('says why it asks about an address Echo chose, and never offers to stop asking', async () => {
    let ask: NonNullable<Message['echo']>['ask']
    await w.ask([use('open_page', { url: 'https://example.com/a' }), submit()], {
      whileAsking: async question => {
        const mine = await w.replyTo(w.ann, question.id)
        ask = mine.echo?.ask
        await w.answer(w.ann, mine.id, ask?.id ?? '')
      },
    })
    expect(ask).toMatchObject({
      question: 'May Echo open this page?',
      why: OWN_ADDRESS_WHY,
      details: [{ name: 'url', value: 'https://example.com/a' }],
    })
    expect(ask?.always).toBeUndefined()
  })

  describe('Always allow', () => {
    const done = submit({ text: 'Booked.' })
    /** Asks for a booking; answers how the reply was while Echo waited, if it did. */
    async function booking(who: Person, always?: boolean) {
      let asked: Message | undefined
      await w.ask([book, done], {
        who,
        whileAsking: async question => {
          asked = await w.replyTo(who, question.id)
          const said = await w.answer(who, asked.id, asked.echo?.ask?.id ?? '', true, always)
          expect(said.status).toBe(200)
        },
      })
      return asked?.echo?.ask
    }
    const list = async (who: Person) =>
      echoAlwaysListSchema.parse(await json(await call(who, 'GET', '/api/messaging/echo-always')))
        .items

    it('runs it now and from then on without asking, for that person alone', async () => {
      const first = await booking(w.ann, true)
      expect(first?.always).toBe('account')
      expect(first).not.toHaveProperty('tool')
      expect(booked).toHaveLength(1)
      expect(await booking(w.ann)).toBeUndefined()
      expect(booked).toHaveLength(2)
      // Anybody else is asked, and an Approve alone is remembered for nobody.
      expect((await booking(w.ben))?.always).toBe('account')
      expect(await booking(w.ben)).toBeDefined()
      expect(await list(w.ben)).toEqual([])
    })

    it('is theirs to see and take back, and then it asks again', async () => {
      await booking(w.ann, true)
      const [kept] = await list(w.ann)
      expect(kept).toMatchObject({ label: 'Cal create', service: 'Team Calendar' })
      const forget = (who: Person) => call(who, 'DELETE', `/api/messaging/echo-always/${kept?.id}`)
      const elsewhere = await world()
      for (const other of [w.ben, w.owner, elsewhere.ann])
        expect((await forget(other)).status).toBe(404)
      expect(await booking(w.ann)).toBeUndefined()
      expect((await forget(w.ann)).status).toBe(204)
      expect(await list(w.ann)).toEqual([])
      expect(await booking(w.ann)).toBeDefined()
    })

    it.each([
      [
        'has every tool ask first',
        async () => {
          const { integrationOrgSettings } = allTables(db)
          await db
            .insert(integrationOrgSettings)
            .values({ tenantId: w.tenantId, mcpServers: 'trusted_only' })
        },
      ],
      [
        'limits what Echo may do alone',
        async () => {
          const { autonomyLimits } = allTables(db)
          await db.insert(autonomyLimits).values({
            tenantId: w.tenantId,
            scope: 'agent',
            key: ECHO_AGENT,
            maxAutonomy: 'approve',
          })
        },
      ],
    ])('counts for nothing, and is not offered, while the workspace %s', async (_, set) => {
      await booking(w.ann, true)
      await set()
      const asked = await booking(w.ann)
      expect(asked).toBeDefined()
      expect(asked?.always).toBeUndefined()
    })

    it('is not taken where it was not offered', async () => {
      const { integrationOrgSettings } = allTables(db)
      await db
        .insert(integrationOrgSettings)
        .values({ tenantId: w.tenantId, mcpServers: 'trusted_only' })
      await w.ask([book, done], {
        whileAsking: async question => {
          const mine = await w.replyTo(w.ann, question.id)
          const askId = mine.echo?.ask?.id ?? ''
          expect((await w.answer(w.ann, mine.id, askId, true, true)).status).toBe(409)
          expect((await w.answer(w.ann, mine.id, askId)).status).toBe(200)
        },
      })
      expect(await list(w.ann)).toEqual([])
    })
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
    // Two for each tool, and one for each of the model's turns with what it has spent.
    expect(sent.length).toBe(31)
    const spent = sent.flatMap(one => one.spent?.tokens ?? [])
    expect(new Set(spent).size).toBe(11)
    expect(spent).toEqual([...spent].sort((a, b) => a - b))
    expect(mine.echo?.spent?.tokens).toBe(spent.at(-1))
    expect(sent.every(one => one.messageId === mine.id && one.steps.length <= 3)).toBe(true)
    expect(sent.every(one => one.to.includes(w.ann.id))).toBe(true)
    for (const other of [w.ben, w.owner, w.admin])
      expect(sent.some(one => one.to.includes(other.id))).toBe(false)
    expect(sent.find(one => one.steps.length)?.steps).toEqual([
      { n: 1, text: 'Searching messages for “word 1”', done: false },
    ])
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

describe('a service both a person and the workspace may connect', () => {
  const FOUND = 'Issue 12 is open.'
  afterEach(() => vi.unstubAllGlobals())

  /** The Issue Tracker, connected for the workspace, and by Ann herself where `own`. */
  async function tracker({
    own,
    approval = 'allow',
  }: {
    own: boolean
    approval?: 'allow' | 'ask'
  }) {
    const tables = allTables(db)
    const { tenantId } = w
    const env = createTestEnv({ FEATURES_ENABLED: 'integrations' })
    await db.insert(tables.integrationOrgSettings).values({ tenantId, mcpServers: 'any' })
    const tool = {
      name: 'find_issue',
      title: null,
      description: 'Find an issue.',
      inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
      readOnlyHint: true,
    }
    const [server] = await db
      .insert(tables.integrationMcpServers)
      .values({
        tenantId,
        slug: 'tracker',
        title: 'Issue Tracker',
        url: 'https://tracker.example.com/mcp',
        auth: { kind: 'none' },
        ownership: 'both',
        shareOrganisationAccount: true,
        tools: [tool],
        toolsFetchedAt: new Date(),
      } as never)
      .returning()
    await db.insert(tables.integrationMcpToolExposures).values({
      tenantId,
      serverId: server?.id,
      toolName: 'find_issue',
      approval,
    } as never)
    const [installation] = await db
      .insert(tables.integrationInstallations)
      .values({
        tenantId,
        integrationId: 'mcp',
        enabled: true,
        policy: { allowUserConnections: true, extraScopes: [] },
      } as never)
      .returning()
    const connection = {
      tenantId,
      installationId: installation?.id,
      integrationId: 'mcp',
      mcpServerId: server?.id,
      label: 'Issue Tracker',
    }
    await db
      .insert(tables.integrationConnections)
      .values([
        { ...connection, ownerType: 'org', slot: 'org' },
        ...(own ? [{ ...connection, ownerType: 'user', ownerUserId: w.ann.id, slot: 'ann' }] : []),
      ] as never)
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      const { id, method } = JSON.parse(await request.text())
      const result =
        method === 'tools/list'
          ? { resultType: 'complete', tools: [{ ...tool, title: undefined }] }
          : method === 'tools/call'
            ? { resultType: 'complete', content: [{ type: 'text', text: FOUND }] }
            : { resultType: 'complete', supportedVersions: ['2026-07-28'], capabilities: {} }
      return Response.json({ jsonrpc: '2.0', id, result })
    })
    return env
  }
  const find = use('tracker_find_issue', { q: 'x' })

  it('Always allow for a service they connected is their choice under My connections, until an admin turns it off', async () => {
    const env = await tracker({ own: true, approval: 'ask' })
    const tables = allTables(db)
    const asks = async (always?: boolean) => {
      let ask: NonNullable<Message['echo']>['ask']
      const { rootId } = await w.ask([find, submit({ text: SECRET })], {
        env,
        whileAsking: async question => {
          const mine = await w.replyTo(w.ann, question.id)
          ask = mine.echo?.ask
          const path = url(w.open, `messages/${mine.id}/answer`)
          const said = { askId: ask?.id, approve: true, always }
          expect((await call(w.ann, 'POST', path, said, env)).status).toBe(200)
        },
      })
      return { ask, reply: await w.replyTo(w.ann, rootId) }
    }
    expect((await asks(true)).ask?.always).toBe('connection')
    const { integrationMcpConnectionToolChoices: choices, integrationConnections } = tables
    const kept = await db
      .select({
        tool: choices.toolName,
        approval: choices.approval,
        owner: integrationConnections.ownerUserId,
      })
      .from(choices)
      .innerJoin(integrationConnections, eq(integrationConnections.id, choices.connectionId))
      .where(eq(choices.tenantId, w.tenantId))
    expect(kept).toEqual([{ tool: 'find_issue', approval: 'allow', owner: w.ann.id }])
    const after = await asks()
    expect(after.ask).toBeUndefined()
    expect(after.reply.body).toBe(SECRET)
    // Its answer is still from their own account.
    expect(after.reply.echo?.privateTo?.mine).toBe(true)

    await db
      .update(tables.integrationMcpToolExposures)
      .set({ approval: 'off' })
      .where(eq(tables.integrationMcpToolExposures.tenantId, w.tenantId))
    const { calls } = await w.ask([submit()], { env })
    expect(JSON.stringify(calls)).not.toContain('tracker_find_issue')
  })

  it.each([
    ['open to the channel through the workspace’s connection', false],
    ['the asker’s alone through their own', true],
  ])('R4: is %s', async (_, own) => {
    const env = await tracker({ own })
    const { rootId, calls } = await w.ask([find, submit({ text: FOUND })], { env })
    expect(JSON.stringify(calls.at(-1))).toContain(FOUND)
    const theirs = await w.replyTo(w.ben, rootId)
    if (own) expect(theirs.body).toBe(privateLine(w.ann.name))
    else {
      expect(theirs).toMatchObject({ body: FOUND, echo: { services: ['Issue Tracker'] } })
      expect(theirs.echo?.privateTo).toBeUndefined()
    }
  })

  it('is the asker’s while it asks them, and open once it has answered', async () => {
    const env = await tracker({ own: false, approval: 'ask' })
    const { rootId } = await w.ask([find, submit({ text: FOUND })], {
      env,
      whileAsking: async question => {
        const theirs = await w.replyTo(w.ben, question.id)
        expect(theirs.body).toBe(privateLine(w.ann.name))
        const mine = await w.replyTo(w.ann, question.id)
        expect((await w.answer(w.ann, mine.id, mine.echo?.ask?.id ?? '')).status).toBe(200)
      },
    })
    expect((await w.replyTo(w.ben, rootId)).body).toBe(FOUND)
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
