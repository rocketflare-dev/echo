/** The version policy: the verdict at every boundary, and a bad setting never locking phones out. */
import { describe, expect, it } from 'vitest'
import { compatFor, compatResponse, oldestAnswered } from '../../src/compat'
import {
  appVerdict,
  CLIENT_API_VERSION,
  type CompatVerdict,
  compatResponseSchema,
  compatVerdict,
} from '../../src/contracts/client-api'

describe('compatVerdict', () => {
  const cases: [client: string, server: string, minimum: string, verdict: CompatVerdict][] = [
    // The same version, and a client ahead within the major.
    ['2.3.4', '2.3.4', '1.0.0', 'current'],
    ['2.3.5', '2.3.4', '1.0.0', 'current'],
    ['2.4.0', '2.3.4', '1.0.0', 'current'],
    // Behind by a patch, a minor and a major the server still answers.
    ['2.3.3', '2.3.4', '1.0.0', 'recommended'],
    ['2.2.9', '2.3.4', '1.0.0', 'recommended'],
    ['1.9.9', '2.3.4', '1.0.0', 'recommended'],
    ['1.0.0', '2.3.4', '1.0.0', 'recommended'],
    // Either side of the minimum, in each part.
    ['2.1.0', '2.3.4', '2.1.0', 'recommended'],
    ['2.0.9', '2.3.4', '2.1.0', 'required'],
    ['1.9.9', '2.0.0', '2.0.0', 'required'],
    ['2.1.1', '2.3.4', '2.1.2', 'required'],
    // The minimum at the server's own version.
    ['2.3.4', '2.3.4', '2.3.4', 'current'],
    ['2.3.3', '2.3.4', '2.3.4', 'required'],
    // Two majors behind is refused even when the minimum would let it in.
    ['0.9.9', '2.0.0', '0.0.0', 'required'],
    ['1.0.0', '2.0.0', '0.0.0', 'recommended'],
    // A newer major than the server's.
    ['3.0.0', '2.9.9', '1.0.0', 'server-behind'],
    ['3.0.0', '2.9.9', '2.9.9', 'server-behind'],
    // The first major has no previous one.
    ['0.9.0', '1.0.0', '0.0.0', 'recommended'],
    ['0.0.0', '0.0.0', '0.0.0', 'current'],
    // Numbers, not text.
    ['2.10.0', '2.9.0', '1.0.0', 'current'],
    ['2.9.0', '2.10.0', '2.10.0', 'required'],
    ['10.0.0', '9.0.0', '8.0.0', 'server-behind'],
    ['9.0.0', '10.0.0', '9.0.0', 'recommended'],
  ]
  it.each(cases)('client %s, server %s, minimum %s: %s', (client, server, minimum, verdict) => {
    expect(compatVerdict(client, { server, minimum })).toBe(verdict)
  })
})

describe('the minimum', () => {
  it('is the start of the previous major by default', () => {
    expect(oldestAnswered('3.4.5')).toBe('2.0.0')
    expect(oldestAnswered('1.0.0')).toBe('0.0.0')
    expect(oldestAnswered('0.4.0')).toBe('0.0.0')
    for (const unset of [undefined, '', '  ']) {
      expect(compatFor(unset, '3.4.5')).toEqual({ response: { server: '3.4.5', minimum: '2.0.0' } })
    }
  })

  it.each(['2.0.0', '2.9.0', '3.0.0', '3.4.5', ' 3.1.0 '])('takes %s', setting => {
    expect(compatFor(setting, '3.4.5')).toEqual({
      response: { server: '3.4.5', minimum: setting.trim() },
    })
  })

  it.each(['3.4.6', '4.0.0', '1.9.9', '0.0.0', '3', '3.1', 'v3.1.0', '3.1.0-beta', 'latest'])(
    'refuses %s, says why and lets phones in',
    setting => {
      const { response, problem } = compatFor(setting, '3.4.5')
      expect(response).toEqual({ server: '3.4.5', minimum: '2.0.0' })
      expect(problem).toMatch(/^MOBILE_MIN_CLIENT_VERSION .+; using 2\.0\.0$/)
      expect(compatVerdict('3.4.5', response)).toBe('current')
    }
  )

  it('never locks out an app built with this server, and is logged once', () => {
    const logged: unknown[] = []
    const logger = { error: (...args: unknown[]) => logged.push(args) }
    // A new config object each time, as a request may bring.
    const config = () => ({ MOBILE_MIN_CLIENT_VERSION: '99.0.0' })
    const answer = () => compatResponse(config() as never, logger as never)
    expect(compatVerdict(CLIENT_API_VERSION, answer())).toBe('current')
    expect(compatResponseSchema.parse(answer())).toEqual(answer())
    expect(logged).toHaveLength(1)
  })
})

describe("the app's own version", () => {
  const plugin = { server: CLIENT_API_VERSION, minimum: '0.0.0' }
  const own = (server: string, minimum = '0.0.0') => ({ ...plugin, app: { server, minimum } })

  it('counts beside the plugin’s: the stricter of the two is the answer', () => {
    expect(appVerdict(own('1.4.0'), '1.4.0')).toBe('current')
    expect(appVerdict(own('1.4.0'), '1.3.0')).toBe('recommended')
    expect(appVerdict(own('1.4.0', '1.4.0'), '1.3.0')).toBe('required')
    expect(appVerdict(own('1.4.0'), '2.0.0')).toBe('server-behind')
    const old = { server: '99.0.0', minimum: '99.0.0' }
    expect(appVerdict({ ...own('1.4.0'), ...old }, '1.4.0')).toBe('required')
  })

  it('says nothing of an app without one, or of a server from before it', () => {
    expect(appVerdict(own('9.0.0', '9.0.0'))).toBe('current')
    expect(appVerdict(plugin, '9.0.0')).toBe('current')
    // An app from before it parses the answer all the same.
    const before = compatResponseSchema.omit({ app: true })
    expect(before.parse(own('1.4.0'))).toEqual(plugin)
  })

  it('has a minimum of its own, and a bad one lets every app in', () => {
    const logged: unknown[] = []
    const logger = { error: (...args: unknown[]) => logged.push(args) }
    const answer = (minimum: string | undefined, api?: string) =>
      compatResponse(
        { MOBILE_MIN_APP_API_VERSION: minimum } as never,
        logger as never,
        api === undefined ? undefined : { api }
      )
    expect(answer('2.1.0', '2.3.0').app).toEqual({ server: '2.3.0', minimum: '2.1.0' })
    expect(answer(undefined, '2.3.0').app).toEqual({ server: '2.3.0', minimum: '1.0.0' })
    expect(answer('2.1.0').app).toBeUndefined()
    expect(logged).toEqual([])
    for (const bad of ['2.4.0', '0.9.0', 'latest'])
      expect(answer(bad, '2.3.0').app).toEqual({ server: '2.3.0', minimum: '1.0.0' })
    expect(JSON.stringify(logged)).toContain('MOBILE_MIN_APP_API_VERSION is above')
    // A version nobody can compare is left out, rather than stopping anyone.
    expect(answer(undefined, 'one').app).toBeUndefined()
    expect(logged).toHaveLength(4)
  })
})
