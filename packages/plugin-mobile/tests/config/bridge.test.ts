/** The bridge from both ends: who the phone answers, and what a page gets where there is no phone. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bridgeCalls, SHELL_ANSWER_EVENT, SHELL_KEY } from '../../src/contracts/bridge'
import { type BridgeActs, createBridge } from '../../src/native/bridge'
import { createClient, type PageWindow } from '../../src/web/client'

const origin = 'https://app.example.com'
const page = `${origin}/orders`

describe('the phone', () => {
  let acts: { [K in keyof BridgeActs]: ReturnType<typeof vi.fn<BridgeActs[K]>> }
  let answers: { id: string; result: unknown }[]
  let links: string[]
  let inFront: boolean
  let receive: ReturnType<typeof createBridge>
  beforeEach(() => {
    acts = {
      share: vi.fn(async () => null),
      openExternal: vi.fn(async () => null),
      badge: vi.fn(async () => null),
    }
    answers = []
    links = []
    inFront = true
    receive = createBridge({
      origin,
      secret: 'mine',
      inFront: () => inFront,
      acts,
      onLink: url => links.push(url),
      run: script => {
        class CustomEvent {
          constructor(
            readonly type: string,
            readonly init: { detail: string }
          ) {}
        }
        const window = {
          dispatchEvent: (e: CustomEvent) => answers.push(JSON.parse(e.init.detail)),
        }
        new Function('window', 'location', 'CustomEvent', script)(window, { origin }, CustomEvent)
      },
    })
  })
  const message = (call: string, args: unknown, part: object = {}) =>
    JSON.stringify({ secret: 'mine', call: JSON.stringify({ v: 1, id: 'a', call, args, ...part }) })
  const url = 'https://other.example/'

  it('does what its own page asks, and says so', async () => {
    await receive(message('openExternal', { url }), page)
    expect(acts.openExternal).toHaveBeenCalledWith({ url })
    expect(answers).toEqual([{ v: 1, id: 'a', result: { ok: true } }])
  })

  it.each([
    ['another site', message('openExternal', { url }), 'https://evil.test/'],
    ['a site that looks like it', message('openExternal', { url }), `${origin}.evil.test/`],
    [
      'a frame, which cannot know the secret',
      JSON.stringify({ ...JSON.parse(message('openExternal', { url })), secret: 'guess' }),
      page,
    ],
    ['a message with no secret', JSON.stringify({ call: '{}' }), page],
    ['words that are not a message', 'hello', page],
    ['a message without end', message('share', { text: 'x'.repeat(40_000) }), page],
  ])('ignores %s, without an answer', async (_, data, from) => {
    await receive(data, from)
    expect(acts.openExternal).not.toHaveBeenCalled()
    expect(acts.share).not.toHaveBeenCalled()
    expect(answers).toEqual([])
  })

  it('a link is taken from the page script only', async () => {
    await receive(JSON.stringify({ secret: 'guess', link: url }), page)
    expect(links).toEqual([])
    await receive(JSON.stringify({ secret: 'mine', link: url }), page)
    expect(links).toEqual([url])
    await receive(JSON.stringify({ secret: 'mine', link: url + 'x'.repeat(40_000) }), page)
    expect(links).toHaveLength(1)
  })

  it.each([
    ['a call from a newer server', 'scan', {}, {}, 'unavailable'],
    ['a name every object has', 'toString', {}, {}, 'unavailable'],
    ['a newer envelope', 'share', { text: 'x' }, { v: 2 }, 'unavailable'],
    ['nothing to share', 'share', { title: 'x' }, {}, 'invalid'],
    ['a script as an address', 'openExternal', { url: 'javascript:alert(1)' }, {}, 'invalid'],
    ['another app’s scheme', 'openExternal', { url: 'intent://x#Intent;end' }, {}, 'invalid'],
    ['a file to share', 'share', { url: 'file:///etc/hosts' }, {}, 'invalid'],
    ['a badge below zero', 'badge', { count: -1 }, {}, 'invalid'],
  ])('%s is answered, and nothing happens', async (_, call, args, part, why) => {
    await receive(message(call, args, part), page)
    expect(answers[0]?.result).toEqual({ ok: false, why })
    for (const act of Object.values(acts)) expect(act).not.toHaveBeenCalled()
  })

  it('opens nothing for a page that is not on screen, or behind the lock', async () => {
    inFront = false
    await receive(message('share', { text: 'x' }), page)
    await receive(message('openExternal', { url }, { id: 'b' }), page)
    expect(answers.map(a => a.result)).toEqual([
      { ok: false, why: 'refused' },
      { ok: false, why: 'refused' },
    ])
    expect(acts.share).not.toHaveBeenCalled()
  })

  it('acts once on a message that arrives twice, even while the first is under way', async () => {
    await Promise.all([
      receive(message('share', { text: 'x' }), page),
      receive(message('share', { text: 'x' }), page),
    ])
    expect(acts.share).toHaveBeenCalledOnce()
    expect(answers).toHaveLength(1)
  })

  it('reports a failure, and does not try again', async () => {
    acts.share.mockRejectedValue(new Error('no'))
    await receive(message('share', { text: 'x' }), page)
    expect(acts.share).toHaveBeenCalledOnce()
    expect(answers[0]?.result).toEqual({ ok: false, why: 'failed' })
  })

  it('says what it can do', async () => {
    await receive(message('capabilities', {}), page)
    const [answer] = answers as unknown as [
      { result: { value: { shell: string; calls: string[] } } },
    ]
    const { value } = answer.result
    expect(value.shell).toBe('mobile')
    expect([...value.calls, 'capabilities'].sort()).toEqual(Object.keys(bridgeCalls).sort())
  })
})

describe('a page', () => {
  const AGENT = 'Mozilla/5.0 RocketflareShell/1'
  function open(part: Partial<PageWindow> & { agent?: string } = {}) {
    const events = new EventTarget()
    const { agent = 'Mozilla/5.0', navigator, ...rest } = part
    const it = {
      open: vi.fn(),
      location: { href: '' },
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      navigator: { userAgent: agent, ...navigator },
      ...rest,
    } as unknown as PageWindow
    if (!('top' in part)) it.top = it
    const answer = (value: unknown) =>
      events.dispatchEvent(
        new CustomEvent(SHELL_ANSWER_EVENT, {
          detail: typeof value === 'string' ? value : JSON.stringify(value),
        })
      )
    return { it, answer, events }
  }
  const url = 'https://other.example/'

  it('is served without a window', async () => {
    const client = createClient(null)
    expect(await client.act('share', { text: 'x' })).toEqual({ ok: false, why: 'unavailable' })
    expect(await client.capabilities()).toEqual({ shell: null, calls: [] })
  })

  it('in a browser uses what the browser has', async () => {
    const share = vi.fn(async () => {})
    const { it } = open({ navigator: { share } as never })
    const client = createClient(it)
    expect(await client.act('share', { text: 'x' })).toEqual({ ok: true })
    expect(share).toHaveBeenCalledWith({ text: 'x' })
    expect(await client.act('openExternal', { url })).toEqual({ ok: true })
    expect(it.open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer')
    expect(await client.act('badge', { count: 2 })).toEqual({ ok: false, why: 'unavailable' })
    expect(await client.capabilities()).toEqual({ shell: null, calls: ['openExternal', 'share'] })
  })

  it.each([
    ['AbortError', 'cancelled'],
    ['NotAllowedError', 'refused'],
    ['DataError', 'failed'],
  ])('in a browser tells %s apart', async (name, why) => {
    const share = async () => {
      throw Object.assign(new Error('x'), { name })
    }
    const client = createClient(open({ navigator: { share } as never }).it)
    expect(await client.act('share', { text: 'x' })).toEqual({ ok: false, why })
  })

  it('checks before it asks anyone', async () => {
    const { it } = open()
    expect(await createClient(it).act('openExternal', { url: 'javascript:alert(1)' })).toEqual({
      ok: false,
      why: 'invalid',
    })
    expect(it.location.href).toBe('')
  })

  it('in the app asks the shell, and hears only the answer to its own question', async () => {
    const { it, answer } = open({ agent: AGENT })
    const post = vi.fn((text: string) => {
      const { id } = JSON.parse(text)
      answer('not json')
      answer({ v: 1, id: 'other', result: { ok: false, why: 'failed' } })
      answer({ v: 1, id, result: { ok: false, why: 'cancelled' } })
    })
    it[SHELL_KEY] = { post }
    expect(await createClient(it).act('share', { text: 'x' })).toEqual({
      ok: false,
      why: 'cancelled',
    })
    expect(post).toHaveBeenCalledOnce()
  })

  describe('with time', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      return () => vi.useRealTimers()
    })

    it('waits for a shell that is late', async () => {
      const { it, answer, events } = open({ agent: AGENT })
      const asked = createClient(it).act('badge', { count: 1 })
      await vi.advanceTimersByTimeAsync(1000)
      it[SHELL_KEY] = {
        post: text => void answer({ v: 1, id: JSON.parse(text).id, result: { ok: true } }),
      }
      events.dispatchEvent(new Event('rocketflare:shell'))
      expect(await asked).toEqual({ ok: true })
    })

    it('never sends twice, nor falls back, when nobody answers', async () => {
      const share = vi.fn(async () => {})
      const post = vi.fn()
      const { it } = open({ agent: AGENT, navigator: { share } as never })
      it.navigator.userAgent = AGENT
      it[SHELL_KEY] = { post }
      const asked = createClient(it).act('share', { text: 'x' })
      await vi.advanceTimersByTimeAsync(600_000)
      expect(await asked).toEqual({ ok: false, why: 'failed' })
      expect(post).toHaveBeenCalledOnce()
      expect(share).not.toHaveBeenCalled()
    })

    it('in a frame does nothing, though it can see the shell', async () => {
      const post = vi.fn()
      const { it } = open({ agent: AGENT, top: {} })
      it[SHELL_KEY] = { post }
      expect(await createClient(it).act('openExternal', { url })).toEqual({
        ok: false,
        why: 'unavailable',
      })
      expect(post).not.toHaveBeenCalled()
      expect(it.open).not.toHaveBeenCalled()
    })
  })
})
