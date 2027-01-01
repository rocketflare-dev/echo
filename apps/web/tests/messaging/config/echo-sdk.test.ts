/**
 * `@rocketflare/echo` (`packages/echo-sdk`) held to Echo's own contracts. The package is published
 * alone, so it has types of its own; this is what keeps them true.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  type AppMe,
  appMeSchema,
  type Posted as EchoPosted,
  postedSchema,
  postSchema,
} from '@rocketflare/shared/apps/index'
import type { newCardSchema } from '@rocketflare/shared/cards/index'
import { plainWords, withoutTokens } from '@rocketflare/shared/cards/text'
import { type Block, parseMessage } from '@rocketflare/shared/messages/format'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { z } from 'zod'
import {
  type Card,
  card,
  createEcho,
  EchoError,
  type EchoOptions,
  escape as escapeWords,
  type Me,
  type Post,
  type Posted,
} from '../../../../../packages/echo-sdk/src/index'

const KEY = `echoapp_${'k'.repeat(43)}`
const URL_ = 'https://echo.example'
const ROOT = path.resolve(import.meta.dirname, '../../../../..')

const posted: EchoPosted = {
  id: '01a1a041-4d7b-4343-8e09-f95f03ed393d',
  url: `${URL_}/channels/x`,
  created: true,
  notified: false,
}
const ok = () => Response.json(posted, { status: 201 })
const refused = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers })

/** An Echo client whose answers are given in turn; the last one repeats. */
function fake(
  answers: (() => Response | Promise<Response>)[] = [ok],
  more: Partial<EchoOptions> = {}
) {
  const calls: { url: string; init: RequestInit }[] = []
  const send = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    const answer = answers[Math.min(calls.length, answers.length) - 1]
    if (!answer) throw new TypeError('no answer')
    return answer()
  })
  return { calls, echo: createEcho({ url: URL_, key: KEY, fetch: send, ...more }) }
}

const body = (call: { init: RequestInit } | undefined) => JSON.parse(String(call?.init.body))

/** Runs the waits between tries without waiting for them. */
async function settle<T>(promise: Promise<T>): Promise<T> {
  const done = promise.then(
    value => ({ value }),
    (error: unknown) => ({ error })
  )
  await vi.runAllTimersAsync()
  const result = await done
  if ('error' in result) throw result.error
  return result.value
}

const failure = async (promise: Promise<unknown>): Promise<EchoError> => {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught
  )
  expect(error).toBeInstanceOf(EchoError)
  return error as EchoError
}

afterEach(() => vi.useRealTimers())

describe('what the SDK sends and reads', () => {
  it('R1 its types are Echo’s', () => {
    type Sent = Omit<Post, 'card'> & { card?: Card }
    type Wanted = z.input<typeof postSchema>
    type WantedCard = z.input<typeof newCardSchema>
    expectTypeOf<Sent>().toExtend<Wanted>()
    expectTypeOf<keyof Sent>().toEqualTypeOf<keyof Wanted>()
    expectTypeOf<Card>().toExtend<WantedCard>()
    expectTypeOf<keyof Card>().toEqualTypeOf<keyof WantedCard>()
    expectTypeOf<EchoPosted>().toExtend<Posted>()
    expectTypeOf<keyof Posted>().toEqualTypeOf<keyof EchoPosted>()
    expectTypeOf<AppMe>().toExtend<Me>()
    expectTypeOf<keyof Me>().toEqualTypeOf<keyof AppMe>()
  })

  it('R1 a post with a card parses with nothing left out', async () => {
    const { echo, calls } = fake()
    const built = card('Deal won')
      .link('https://crm.example/deals/1')
      .text(`*Well done* ${escapeWords('Ann_')}`)
      .status('Won', 'good')
      .field('Value', '£12,000')
      .field('Owner', 'Ann', { url: 'https://crm.example/people/2' })
      .open('Open deal', 'https://crm.example/deals/1')
      .waiting()
    await echo.post({
      channel: 'deals',
      text: 'News',
      card: built,
      key: 'deal-1',
      threadKey: 'deal-0',
      urgent: true,
    })
    const sent = body(calls[0])
    expect(postSchema.parse(sent)).toEqual(sent)
    expect(sent.card).toEqual(built.toJSON())
    expect(sent.card.waiting).toBe(true)
    expect(sent.card.fields).toHaveLength(2)
    expect(calls[0]?.url).toBe(`${URL_}/api/hooks/messaging/apps/v1/messages`)
    expect(calls[0]?.init).toMatchObject({
      method: 'POST',
      redirect: 'manual',
      headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    })

    await echo.post({ card: { title: 'Plain', status: { label: 'No tone' } } })
    expect(postSchema.parse(body(calls[1])).card?.status?.tone).toBe('neutral')
  })

  it('R1 takes Echo’s answers, and removes and asks by the right addresses', async () => {
    const me: AppMe = {
      workspace: { name: 'Acme' },
      app: { id: posted.id, name: 'Deals', mayNotify: false },
      channels: [{ id: posted.id, name: 'deals' }],
    }
    const { echo, calls } = fake([
      () => Response.json(postedSchema.parse(posted)),
      () => new Response(null, { status: 204 }),
      () => Response.json(appMeSchema.parse(me)),
    ])
    expect(await echo.post({ text: 'hi' })).toEqual(posted)
    await echo.remove('a/b?c', { channel: 'the deals' })
    expect(await echo.me()).toEqual(me)
    expect(calls.map(call => `${call.init.method} ${call.url.split('/v1')[1]}`)).toEqual([
      'POST /messages',
      'DELETE /messages/a%2Fb%3Fc?channel=the%20deals',
      'GET /me',
    ])
  })

  it.each(['.', '..', ''])('R1 refuses to remove %j, which is a path', async name => {
    const { echo, calls } = fake()
    expect((await failure(echo.remove(name))).code).toBe('bad_input')
    expect(calls).toHaveLength(0)
  })

  it('R1 takes Echo’s address with or without a slash, and only https or localhost', async () => {
    for (const url of ['https://echo.example/', 'http://localhost:3140', 'http://127.0.0.1:1/']) {
      const calls: string[] = []
      await createEcho({
        url,
        key: KEY,
        fetch: async to => {
          calls.push(String(to))
          return ok()
        },
      }).post({ text: 'hi' })
      expect(calls).toEqual([`${url.replace(/\/$/, '')}/api/hooks/messaging/apps/v1/messages`])
    }
    for (const url of [
      'http://echo.example',
      'http://localhost.example',
      'ftp://echo.example',
      'echo.example',
      'https://a:b@echo.example',
      'https://echo.example?x=1',
    ]) {
      expect(() => createEcho({ url, key: KEY }), url).toThrow(EchoError)
    }
  })
})

describe('when it goes wrong', () => {
  const lost = () => Promise.reject(new TypeError(`fetch failed for Bearer ${KEY}`))

  it.each([
    ['429', () => refused(429)],
    ['503', () => refused(503)],
    ['a lost connection', lost],
  ])('R1 tries again on %s only when there is a key', async (_name, answer) => {
    vi.useFakeTimers()
    const keyed = fake([answer, answer, ok])
    await settle(keyed.echo.post({ text: 'hi', key: 'k' }))
    expect(keyed.calls).toHaveLength(3)

    const bare = fake([answer, ok])
    expect((await failure(settle(bare.echo.post({ text: 'hi' })))).retryable).toBe(true)
    expect(bare.calls).toHaveLength(1)

    const again: ((e: typeof bare.echo) => Promise<unknown>)[] = [e => e.remove('k'), e => e.me()]
    for (const run of again) {
      const { echo, calls } = fake([answer])
      await failure(settle(run(echo)))
      expect(calls).toHaveLength(3)
    }
  })

  it('R1 waits as long as Retry-After asks, up to ten seconds', async () => {
    for (const [header, wait] of [
      ['2', 2000],
      ['3600', 10_000],
    ] as const) {
      vi.useFakeTimers()
      const { echo, calls } = fake([() => refused(429, {}, { 'retry-after': header }), ok])
      const done = echo.post({ text: 'hi', key: 'k' })
      await vi.advanceTimersByTimeAsync(wait - 1)
      expect(calls).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)
      await done
      expect(calls).toHaveLength(2)
      vi.useRealTimers()
    }
  })

  it('R1 does not try again what will not change', async () => {
    const { echo, calls } = fake([
      () => refused(401, { error: 'That key was refused', code: 'app_key_refused' }),
    ])
    const error = await failure(echo.post({ text: 'hi', key: 'k' }))
    expect(error).toMatchObject({
      code: 'app_key_refused',
      status: 401,
      retryable: false,
      message: 'That key was refused',
    })
    expect(calls).toHaveLength(1)
  })

  it('R1 gives every try a time limit', async () => {
    const hang = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
        })
    )
    const echo = createEcho({ url: URL_, key: KEY, fetch: hang, timeoutMs: 5 })
    expect(await failure(echo.post({ text: 'hi' }))).toMatchObject({
      code: 'timeout',
      status: 0,
      retryable: true,
    })
  })

  it('R1 follows no redirect', async () => {
    const { echo, calls } = fake([
      () => new Response(null, { status: 307, headers: { location: 'https://other.example' } }),
    ])
    expect((await failure(echo.post({ text: 'hi', key: 'k' }))).code).toBe('redirect')
    expect(calls).toHaveLength(1)
  })

  it('R1 an error never holds the key, nor the answer beyond Echo’s own words', async () => {
    vi.useFakeTimers()
    const answers = [
      lost,
      () => refused(400, { error: `no ${KEY}`, code: KEY, secret: 'other' }),
      () => new Response('<html>secret page</html>', { status: 500 }),
      () => new Response('<html>secret page</html>', { status: 200 }),
    ]
    for (const answer of answers) {
      const error = await failure(settle(fake([answer]).echo.me()))
      const all = `${error.message} ${error.code} ${error.stack} ${JSON.stringify(error)} ${error.cause}`
      expect(all).not.toContain(KEY)
      expect(all).not.toContain('secret')
    }
    for (const key of ['', 'a\nb', 'a b']) {
      expect(() => createEcho({ url: URL_, key })).toThrow(EchoError)
    }
  })
})

/** What a reader sees: every run of words, its marks and where it leads, and the kind of each block. */
const looks = (blocks: Block[]) =>
  blocks.map(block =>
    block.kind === 'line'
      ? block.content.map(part =>
          part.kind === 'text' ? [part.text, part.marks, part.href ?? null] : part
        )
      : block.kind
  )

const AWKWARD = [
  '*bold* _it_ ~no~ `code`',
  'snake_case 2*3*4 **x** \\',
  'a \\* b \\\\ c\\d',
  '- a list\n* too\n• and\n> a quote\n>\n1. first\n10. tenth',
  '```\ncode\n```',
  '[words](https://a.example) and [a](b)',
  '[https://good.example](https://bad.example)',
  '[a\\]b](https://a.example/x_(y)) [[n]](https://a.example)',
  'see https://a.example/a_b_c?d=*e*&f=~g~ now',
  '*https://a.example* _www.a.example_ (https://a.example/)',
  'https://a.example/`x` and https://a.example\\_',
  '<@channel> <@echo> <@01a1a041-4d7b-4343-8e09-f95f03ed393d> <@ann@example.com>',
  '  spaced  out  \n\n\ttab',
  '😀*😀*😀 café_ ünder_score',
]

/** One token inside another. */
const NESTED = ['<<@channel>>', '<@<@channel>>', '<<@a>@channel>', '<@a<@channel>b>']

describe('escape', () => {
  it.each([...AWKWARD, ...NESTED])('R1 shows %j as Echo’s own plainWords does', words => {
    expect(looks(parseMessage(escapeWords(words)))).toEqual(looks(parseMessage(plainWords(words))))
  })

  it('R1 shows words made at random exactly as they were', () => {
    const pieces = [
      ...'*_~`\\[]()<>-•.>@:/ \n1a',
      '```',
      'https://a.example',
      'www.a.example',
      '](https://a.example)',
      '<@channel>',
      '- ',
      '2. ',
    ]
    let seed = 7
    const next = (below: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % below
    }
    const seen = (text: string) =>
      parseMessage(text)
        .map(block => {
          expect(block.kind, JSON.stringify(text)).toBe('line')
          return block.kind === 'line'
            ? block.content
                .map(part => {
                  expect(part.kind, JSON.stringify(text)).toBe('text')
                  expect(part.marks, JSON.stringify(text)).toEqual([])
                  return part.kind === 'text' ? part.text : ''
                })
                .join('')
            : ''
        })
        .join('\n')
    for (let run = 0; run < 20_000; run++) {
      const words = Array.from({ length: 1 + next(14) }, () => pieces[next(pieces.length)]).join('')
      // Echo's own `plainWords` is compared above; here the words themselves are the measure.
      expect(seen(escapeWords(words)), JSON.stringify(words)).toBe(withoutTokens(words))
    }
  })

  it('R1 leaves no mention, however the token is wrapped', () => {
    for (const words of [...NESTED, '<<<@echo>>>', '<<@ann@example.com>>']) {
      expect(escapeWords(words), words).not.toMatch(/<@/)
    }
  })
})

describe('publishing', () => {
  const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8')

  it('R9 is a package of its own, released by its own tag and never by Echo’s deploy', () => {
    const pkg = JSON.parse(read('packages/echo-sdk/package.json'))
    expect(pkg).toMatchObject({ name: '@rocketflare/echo', license: 'MIT', type: 'module' })
    expect(pkg.private).toBeUndefined()
    expect(pkg.dependencies).toBeUndefined()

    const workflow = read('.github/workflows/publish-sdk.yml')
    expect(workflow).toContain("tags: ['sdk-v*']")
    expect(workflow).toContain('environment: npm')
    expect(workflow).toContain('id-token: write')
    expect(workflow).not.toContain('NPM_TOKEN:')

    // Nothing but a published Release, or a person, starts the deploy.
    const deploy = read('.github/workflows/deploy.yml')
    const on = deploy.slice(deploy.indexOf('\non:'), deploy.indexOf('\nconcurrency:'))
    expect(on).toContain('release:')
    expect(on).not.toMatch(/\bpush:|\bcreate:|tags:/)
  })
})
