/** The shape comparison, by mutation: what each kind of change means for a phone built before it. */

import { defineRoute } from '@rocketflare/kit-contracts/routes/contract'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { bridgeCalls } from '../../src/contracts/bridge'
import { CLIENT_API_VERSION } from '../../src/contracts/client-api'
import { CLIENT_ROUTES } from '../../src/contracts/client-routes'
import {
  type AppContract,
  appContractProblems,
  appRecordProblem,
  appShapeProblems,
  appShapes,
  clientShapes,
  type RouteShape,
  recordedShapes,
  type Shape,
  shapeChanges,
  shapeProblem,
  shapesOf,
  stepCovers,
} from '../../src/testing'

const route = (body: z.ZodType | undefined, response: z.ZodType | null, query?: z.ZodType) =>
  shapesOf([{ route: defineRoute({ id: 't', method: 'POST', path: '/t', body, response, query }) }])

type Expected = 'breaking' | 'addition' | 'none'
const levelOf = (changes: ReturnType<typeof shapeChanges>): Expected =>
  changes.some(c => c.level === 'breaking') ? 'breaking' : changes.length > 0 ? 'addition' : 'none'

const base = z.object({ a: z.string(), b: z.number().optional() })
const loop: z.ZodType = z.object({ name: z.string(), children: z.lazy(() => z.array(loop)) })
const loop2: z.ZodType = z.object({ name: z.number(), children: z.lazy(() => z.array(loop2)) })
const tagged = <T extends z.ZodType>(k: string, v: T) => z.object({ k: z.literal(k), v })

/** Each change, and what it means where a phone SENDS the value and where it READS it. */
const changes: [name: string, was: z.ZodType, now: z.ZodType, sent: Expected, read: Expected][] = [
  ['nothing', base, z.object({ a: z.string(), b: z.number().optional() }), 'none', 'none'],
  ['only prose', base, base.describe('Words'), 'none', 'none'],
  [
    'an optional field added',
    base,
    base.extend({ c: z.string().optional() }),
    'addition',
    'addition',
  ],
  ['a required field added', base, base.extend({ c: z.string() }), 'breaking', 'addition'],
  [
    'a field with a default added',
    base,
    base.extend({ c: z.string().default('x') }),
    'addition',
    'addition',
  ],
  ['a required field removed', base, base.omit({ a: true }), 'breaking', 'breaking'],
  ['an optional field removed', base, base.omit({ b: true }), 'breaking', 'addition'],
  ['required made optional', base, base.partial(), 'addition', 'breaking'],
  ['optional made required', base, base.required(), 'breaking', 'addition'],
  [
    'a field made nullable',
    base,
    base.extend({ a: z.string().nullable() }),
    'addition',
    'breaking',
  ],
  [
    'null no longer allowed',
    base.extend({ a: z.string().nullable() }),
    base,
    'breaking',
    'addition',
  ],
  ['a type changed', base, base.extend({ a: z.number() }), 'breaking', 'breaking'],
  ['integer widened to number', z.int(), z.number(), 'addition', 'breaking'],
  ['an enum value added', z.enum(['x', 'y']), z.enum(['x', 'y', 'z']), 'addition', 'breaking'],
  ['an enum value removed', z.enum(['x', 'y']), z.enum(['x']), 'breaking', 'addition'],
  ['an enum opened to any string', z.enum(['x', 'y']), z.string(), 'addition', 'breaking'],
  ['a limit tightened', z.string().max(10), z.string().max(5), 'breaking', 'addition'],
  ['a limit raised', z.string().max(10), z.string().max(20), 'addition', 'breaking'],
  ['a lower bound added', z.number(), z.number().min(1), 'breaking', 'addition'],
  ['a format demanded', z.string(), z.uuid(), 'breaking', 'addition'],
  ['a date turned into a number', z.coerce.date(), z.number(), 'breaking', 'breaking'],
  [
    'a list made to hold something else',
    z.array(z.string()),
    z.array(z.number()),
    'breaking',
    'breaking',
  ],
  [
    'an empty list refused',
    z.array(z.string()),
    z.array(z.string()).min(1),
    'breaking',
    'addition',
  ],
  ['a closed value opened', base, base.extend({ a: z.unknown() }), 'addition', 'breaking'],
  ['unknown fields refused', base, z.strictObject(base.shape), 'addition', 'addition'],
  [
    'a record value changed',
    z.record(z.string(), z.string()),
    z.record(z.string(), z.number()),
    'breaking',
    'breaking',
  ],
  [
    'a variant added',
    z.discriminatedUnion('k', [tagged('p', z.string())]),
    z.discriminatedUnion('k', [tagged('p', z.string()), tagged('q', z.string())]),
    'addition',
    'breaking',
  ],
  [
    'a variant removed',
    z.discriminatedUnion('k', [tagged('p', z.string()), tagged('q', z.string())]),
    z.discriminatedUnion('k', [tagged('p', z.string())]),
    'breaking',
    'addition',
  ],
  [
    'a field inside one variant changed',
    z.discriminatedUnion('k', [tagged('p', z.string()), tagged('q', z.string())]),
    z.discriminatedUnion('k', [tagged('p', z.string()), tagged('q', z.number())]),
    'breaking',
    'breaking',
  ],
  ['a change inside a schema that contains itself', loop, loop2, 'breaking', 'breaking'],
  [
    'a tuple entry added',
    z.tuple([z.string()]),
    z.tuple([z.string(), z.string()]),
    'breaking',
    'breaking',
  ],
]

describe('what a change means', () => {
  it.each(changes)('%s', (_name, was, now, sent, read) => {
    expect(levelOf(shapeChanges(route(was, null), route(now, null))), 'sent').toBe(sent)
    expect(levelOf(shapeChanges(route(undefined, was), route(undefined, now))), 'read').toBe(read)
  })

  it('reads a query as sent, and lets one appear unless it demands something', () => {
    const q = (query?: z.ZodType) => route(undefined, null, query)
    expect(levelOf(shapeChanges(q(), q(z.object({ p: z.string().optional() }))))).toBe('addition')
    expect(levelOf(shapeChanges(q(), q(z.object({ p: z.string() }))))).toBe('breaking')
    expect(levelOf(shapeChanges(q(z.object({ p: z.string().optional() })), q()))).toBe('breaking')
  })

  it('counts a body or an answer that appears or goes', () => {
    expect(levelOf(shapeChanges(route(undefined, null), route(base, null)))).toBe('breaking')
    expect(levelOf(shapeChanges(route(base, null), route(undefined, null)))).toBe('breaking')
    expect(levelOf(shapeChanges(route(undefined, null), route(undefined, base)))).toBe('addition')
    expect(levelOf(shapeChanges(route(undefined, base), route(undefined, null)))).toBe('breaking')
  })

  it('names the field, not the whole answer', () => {
    const was = route(undefined, z.object({ items: z.array(base) }))
    const now = route(undefined, z.object({ items: z.array(base.extend({ a: z.number() })) }))
    expect(shapeChanges(was, now)).toEqual([
      {
        level: 'breaking',
        route: 't',
        what: 'response items[].a: number is not accepted, only string',
      },
    ])
  })
})

describe('the real routes', () => {
  const current = clientShapes()
  type Full = RouteShape & { body: Shape; response: Shape }
  const mutated = (id: string, change: (shape: Full) => void) => {
    const copy = structuredClone(current)
    change(copy[id] as Full)
    return copy
  }
  const properties = (shape: Shape | null) => shape?.properties as Record<string, Shape>

  it('covers every part a screen uses', () => {
    const bridge = ['message', ...Object.keys(bridgeCalls)].map(name => `bridge.${name}`)
    expect(Object.keys(current)).toEqual([
      ...CLIENT_ROUTES.map(r => r.route.id),
      'live.event',
      ...bridge,
    ])
    expect(Object.keys(current['chat.conversations.messages.send']?.events ?? {})).not.toEqual([])
  })

  it('is unchanged against itself, and survives being written as JSON', () => {
    expect(shapeChanges(JSON.parse(JSON.stringify(current)), current)).toEqual([])
  })

  it.each<[string, string, (shape: Full) => void]>([
    ['the path moves', 'mobile.compat', s => (s.path = '/api/elsewhere')],
    ['a route starts asking for a session', 'mobile.compat', s => (s.auth = 'signed-in')],
    [
      'an answer field goes',
      'notifications.unread-count',
      s => {
        delete properties(s.response).count
        s.response.required = []
      },
    ],
    [
      'a body starts demanding a field',
      'agents.runs.interrupts.resolve',
      s => (s.body.required = ['status', 'reason']),
    ],
    [
      'a stream answers in another form',
      'chat.conversations.messages.send',
      s => (s.answer = 'ndjson'),
    ],
    [
      'a stream gains an event type',
      'chat.conversations.messages.send',
      s =>
        (s.response.oneOf as Shape[]).push({
          type: 'object',
          properties: { type: { const: 'NEW' } },
          required: ['type'],
        }),
    ],
    [
      'a custom event loses a field',
      'chat.conversations.messages.send',
      s => {
        const event = s.events['kit.chat.ids'] as Shape
        delete properties(event).conversationId
        event.required = (event.required as string[]).filter(n => n !== 'conversationId')
      },
    ],
  ])('%s: breaking', (_name, id, change) => {
    expect(levelOf(shapeChanges(current, mutated(id, change)))).toBe('breaking')
  })

  it('a route dropped is breaking, one added is not', () => {
    const { 'mobile.compat': _gone, ...rest } = current
    expect(levelOf(shapeChanges(current, rest))).toBe('breaking')
    expect(levelOf(shapeChanges(rest, current))).toBe('addition')
  })

  // Runs here and in the plugin matrix, never in an app's gate: an app has its own, softer check.
  it('the committed record is exactly what this kit gives, at this version', () => {
    const problem = shapeProblem(recordedShapes, clientShapes(), CLIENT_API_VERSION)
    if (problem) expect.fail(problem)
  })
})

describe('the version step', () => {
  const breaking = [{ level: 'breaking', route: 't', what: '' }] as const
  const addition = [{ level: 'addition', route: 't', what: '' }] as const
  it.each([
    ['1.2.3', '1.2.3', false, false, true],
    ['1.2.3', '1.2.4', false, false, true],
    ['1.2.3', '1.3.0', false, true, true],
    ['1.2.3', '2.0.0', true, true, true],
    ['1.2.3', '1.1.0', false, false, true],
    ['2.0.0', '1.9.0', false, false, true],
  ])('%s to %s', (was, now, forBreaking, forAddition, forNothing) => {
    expect(stepCovers(was, now, breaking)).toBe(forBreaking)
    expect(stepCovers(was, now, [...addition, ...breaking])).toBe(forBreaking)
    expect(stepCovers(was, now, addition)).toBe(forAddition)
    expect(stepCovers(was, now, [])).toBe(forNothing)
  })

  it('says what broke, then asks for the record once the version has moved', () => {
    const record = { version: '1.0.0', routes: route(undefined, base) }
    const now = route(undefined, base.partial())
    expect(shapeProblem(record, record.routes, '1.0.0')).toBeNull()
    const problem = shapeProblem(record, now, '1.4.0')
    expect(problem).toContain('✖ t: response a may now be missing, and an old phone needs it')
    expect(problem).toContain('by a major')
    expect(shapeProblem(record, now, '2.0.0')).toMatch(/recorded at 1\.0\.0\. Run: /)
    expect(shapeProblem({ version: '2.0.0', routes: now }, now, '2.0.0')).toBeNull()
  })

  it('fails an app on a break only, and says what an app can do', () => {
    const record = { version: '1.0.0', routes: route(undefined, base) }
    const none = { breaks: null, added: null }
    expect(appShapeProblems(record, record.routes)).toEqual(none)

    const grown = route(undefined, base.extend({ extra: z.string().optional() }))
    expect(shapeProblem(record, grown, '1.0.0')).toContain('by a minor')
    const { breaks, added } = appShapeProblems(record, grown)
    expect(breaks).toBeNull()
    expect(added).toContain('+ t: ')

    const broken = appShapeProblems(record, route(undefined, base.partial()))
    expect(broken.breaks).toContain('✖ t: response a may now be missing')
    expect(broken.breaks).toContain('pnpm plugin upgrade mobile')
    expect(broken.breaks).toContain('hold the kit upgrade')
    expect(broken.breaks).not.toContain('CLIENT_API_VERSION')
  })
})

describe("the app's own routes and events", () => {
  const poll = z.object({
    id: z.uuid(),
    state: z.enum(['open', 'closed']),
    note: z.string().optional(),
  })
  const contract = (reads: z.ZodType = poll, sends?: z.ZodType, hears: z.ZodType = base) =>
    appShapes({
      routes: [
        {
          route: defineRoute({
            id: 'polls.vote',
            method: 'POST',
            path: '/api/polls/:id',
            body: sends ?? z.object({ choice: z.string() }),
            response: reads,
          }),
        },
      ],
      events: { 'polls:votes': hears },
    } satisfies AppContract)
  const record = { version: '1.2.0', routes: contract() }
  const check = (now: ReturnType<typeof contract>, version = '1.2.0') =>
    appContractProblems(record, now, version)

  it('says nothing while nothing changes', () => {
    expect(Object.keys(record.routes)).toEqual(['polls.vote', 'live.polls:votes'])
    expect(check(contract())).toEqual({ breaks: null, added: null })
  })

  it.each<[string, ReturnType<typeof contract>, string]>([
    ['a field is removed', contract(poll.omit({ state: true })), 'state is no longer sent'],
    [
      'an enum gains a value',
      contract(poll.extend({ state: z.enum(['open', 'closed', 'late']) })),
      '"late"',
    ],
    ['a type changes', contract(poll.extend({ id: z.number() })), 'id: number'],
    [
      'a request field is demanded',
      contract(poll, z.object({ choice: z.string(), why: z.string() })),
      'why is now required',
    ],
    [
      'an event loses a field',
      contract(poll, undefined, base.omit({ a: true })),
      'live.polls:votes',
    ],
  ])('fails when %s, and says what to do', (_name, now, words) => {
    const { breaks, added } = check(now)
    expect(added).toBeNull()
    expect(breaks).toContain(words)
    expect(breaks).toContain('90 days')
    expect(breaks).toContain('record-shapes.ts --app')
    // A minor is not enough. A major is, and then the record is asked for.
    expect(check(now, '1.9.0').breaks).toContain('90 days')
    expect(check(now, '2.0.0').breaks).toMatch(/is 2\.0\.0 and its shapes are recorded at 1\.2\.0/)
    expect(appRecordProblem(record, now, '1.9.0')).toContain('90 days')
    expect(appRecordProblem(record, now, '2.0.0')).toBeNull()
  })

  it('passes a new optional field with a word, which is recorded at a minor', () => {
    const now = contract(poll.extend({ closesAt: z.string().optional() }))
    const { breaks, added } = check(now)
    expect(breaks).toBeNull()
    expect(added).toContain('polls.vote: response: closesAt added')
    expect(appRecordProblem(record, now, '1.2.0')).toContain('by a minor')
    expect(appRecordProblem(record, now, '1.3.0')).toBeNull()
    expect(check(now, '1.3.0').breaks).toContain('Record it')
  })

  it('needs a version, a first record of any, and names that differ', () => {
    expect(appContractProblems(record, record.routes, undefined).breaks).toContain('identity.ts')
    expect(appRecordProblem(null, record.routes, undefined)).toContain('identity.ts')
    expect(appRecordProblem(null, record.routes, '1.0.0')).toBeNull()
    const route = defineRoute({ id: 'a', method: 'GET', path: '/a', response: base })
    expect(() => appShapes({ routes: [{ route }, { route }] })).toThrow('called a')
  })
})
