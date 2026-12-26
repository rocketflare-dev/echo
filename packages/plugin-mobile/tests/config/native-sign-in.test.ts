import { createHash } from 'node:crypto'
import { nativeSignInRoute, redeemNativeSignInRoute } from '@rocketflare/kit-contracts/routes/auth'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { returnLink, returnLinkOf, verifiedReturnLink } from '../../src/contracts/sign-in'
import { ApiError, OfflineError } from '../../src/native/errors'
import { claimReturnLink, onReturnLink } from '../../src/native/links'
import { createHandoff, readReturn } from '../../src/native/pkce'
import { createSignIn, type SignInState } from '../../src/native/sign-in'
import { signInProblem } from '../../src/native/sign-in-words'
import { mobileEngine } from '../../src/server'

const crypto = {
  randomBytes: (n: number) => new Uint8Array(n).map((_, i) => 250 + (i % 6)),
  sha256: async (text: string) => createHash('sha256').update(text).digest('base64'),
}

describe('the sign-in handoff', () => {
  it('is what the kit takes', async () => {
    const { verifier, challenge, state } = await createHandoff(crypto)
    const redirect_uri = returnLink('acme')
    expect(nativeSignInRoute.query.parse({ redirect_uri, challenge, state })).toBeTruthy()
    const code = 'c'.repeat(43)
    expect(redeemNativeSignInRoute.body.parse({ code, verifier })).toEqual({ code, verifier })
  })

  it('sends a challenge that matches its verifier, all url-safe', async () => {
    const { verifier, challenge } = await createHandoff(crypto)
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/)
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'))
  })

  it('takes the code only from the answer to this request', () => {
    expect(readReturn('acme://auth?code=abc&state=s1', { state: 's1' })).toBe('abc')
    expect(() => readReturn('acme://auth?code=abc', { state: null })).toThrow('did not start here')
    for (const link of [
      'acme://auth?code=abc&state=s2',
      'acme://auth?code=abc',
      'acme://auth?state=s1',
    ])
      expect(() => readReturn(link, { state: 's1' })).toThrow('did not start here')
  })
})

describe('a sign-in, from the button to the session', () => {
  const HOUR = 60 * 60 * 1000
  let kept: string | null
  let clock: number
  let redeemed: string[]
  let refusal: Error | null
  let shown: SignInState[]
  /** What the browser gave the app: its answer to the last request, or null when it was closed. */
  let browser: (answer: string) => string | null
  let answer: string

  beforeEach(() => {
    kept = null
    clock = Date.UTC(2027, 0, 1)
    redeemed = []
    refusal = null
    shown = []
    browser = link => link
  })
  let codes = 0
  /** The app starting: only what it kept is as it was. */
  const app = (origin = 'https://app.example.com') =>
    createSignIn({
      origin,
      crypto: { ...crypto, randomBytes: n => new Uint8Array(n).map((_, i) => i + ++codes) },
      keep: {
        read: async () => kept,
        write: async text => {
          kept = text
        },
        drop: async () => {
          kept = null
        },
      },
      async open({ state }) {
        answer = `acme://auth?code=code${++codes}&state=${state}`
        return browser(answer)
      },
      async redeem(code, verifier) {
        redeemed.push(code)
        expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/)
        if (refusal) throw refusal
      },
      show: state => shown.push(state),
      now: () => clock,
    })
  const end = () => shown.at(-1)
  const DONE = { busy: false, problem: null }

  it('redeems the code once, though the browser and the router both bring the link', async () => {
    const signIn = app()
    browser = link => {
      signIn.returned(link)
      return link
    }
    await signIn.start()
    await vi.waitFor(() => expect(end()).toEqual(DONE))
    expect(redeemed).toHaveLength(1)
    // The button was never free in between.
    expect(shown.slice(0, -1).every(state => state.busy)).toBe(true)
    expect(kept).toBeNull()
  })

  it('says nothing when the person closes the browser', async () => {
    browser = () => null
    await app().start()
    expect(shown).toEqual([{ busy: true, problem: null }, DONE])
    expect(redeemed).toEqual([])
  })

  it.each([
    ['after the browser was closed', false],
    ['after the phone stopped the app', true],
  ])('takes the link of a mail opened %s', async (_name, stopped) => {
    browser = () => null
    let signIn = app()
    await signIn.start()
    if (stopped) signIn = app()
    await signIn.returned(answer)
    expect(redeemed).toHaveLength(1)
    expect(end()).toEqual(DONE)
  })

  it('takes no link an hour later, twice, for another server, or that nothing here asked for', async () => {
    browser = () => null
    const signIn = app()
    await signIn.start()
    await app('https://other.example.com').returned(answer)
    expect(end()?.problem).toBeInstanceOf(Error)
    await signIn.returned('acme://auth?code=stolen&state=somebody-else')
    expect(end()?.problem).toBeInstanceOf(Error)
    clock += HOUR
    await app().returned(answer)
    expect(redeemed).toEqual([])

    // None of that ended what was started here.
    clock -= 1
    await app().returned(answer)
    expect(redeemed).toHaveLength(1)
    await app().returned(answer)
    expect(redeemed).toHaveLength(1)
  })

  it('shows why the server refused, and starts afresh', async () => {
    refusal = new ApiError(400, 'no', 'invalid_code')
    const signIn = app()
    await signIn.start()
    expect(end()).toEqual({ busy: false, problem: refusal })
    refusal = null
    await signIn.start()
    expect(end()).toEqual(DONE)
  })

  it('hears of a link that started the app, and of one that comes later', () => {
    claimReturnLink('/auth?code=a&state=b', 'acme')
    const heard: string[] = []
    const stop = onReturnLink(link => heard.push(link))
    claimReturnLink('acme://auth?code=c&state=d', 'acme')
    claimReturnLink('/inbox', 'acme')
    stop()
    expect(heard).toEqual(['acme://app/auth?code=a&state=b', 'acme://auth?code=c&state=d'])
  })
})

describe('the verified return link', () => {
  const origin = 'https://app.example.com'
  const allowed = (verifiedOrigins?: string[]) =>
    mobileEngine({ name: 'Acme', scheme: 'acme', verifiedOrigins })
      .nativeSignIn.filter(app => app.name === 'Acme')
      .map(app => [app.redirectUri, 'developmentOnly' in app && !!app.developmentOnly])

  it('leaves the scheme to development once there is one', () => {
    expect(allowed()).toEqual([['acme://auth', false]])
    expect(allowed([origin])).toEqual([
      [verifiedReturnLink(origin), false],
      ['acme://auth', true],
    ])
  })

  it('is what a build for that server uses, and no other build', () => {
    const app = { scheme: 'acme', verifiedOrigins: [origin] }
    expect(returnLinkOf({ ...app, origin })).toBe(allowed([origin])[0]?.[0])
    expect(returnLinkOf({ ...app, origin: 'http://localhost:3000' })).toBe('acme://auth')
    expect(returnLinkOf({ scheme: 'acme', origin })).toBe('acme://auth')
  })
})

describe('a refusal, on the phone', () => {
  const said = (code: string) => signInProblem(new ApiError(403, 'The server’s own words', code))
  const unknown = said('something_new')

  // `csrf_failed` is for a web page: the app sends no `Origin`.
  const codes = redeemNativeSignInRoute.errors.flatMap(({ code }) =>
    code && code !== 'csrf_failed' ? [code] : []
  )

  it.each(codes)('%s is explained', code => {
    expect(said(code)).not.toBe(unknown)
  })

  it('is never the server’s own words, and silence is told apart', () => {
    expect(unknown).toBe('The server could not sign you in. Try again in a moment.')
    expect(signInProblem(new OfflineError())).toContain('No connection')
  })
})

it('the server signs people in to this app, and to Preview in development only', () => {
  const { nativeSignIn } = mobileEngine({ name: 'Acme', scheme: 'acme' })
  expect(nativeSignIn).toEqual([
    { name: 'Acme', redirectUri: 'acme://auth' },
    {
      name: 'Rocketflare Preview',
      redirectUri: 'rocketflare-preview://auth',
      developmentOnly: true,
    },
  ])
})
