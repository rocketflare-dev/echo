/**
 * Who is signed in. The screens show whatever `state.saved` can read, so these tests hold the
 * promise that nobody sees what another person or organisation saved, at every moment on the way.
 */
import type { SessionResponse } from '@rocketflare/kit-contracts/identity/auth'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { ApiError, OfflineError } from '../../src/native/errors'
import { loadSaved } from '../../src/native/saved/load'
import { createSavedStore } from '../../src/native/saved/store'
import {
  createSessionKeeper,
  type SessionServer,
  type SessionState,
} from '../../src/native/session-keeper'
import { fakePhone } from './fake-phone'

vi.mock('@rocketflare/kit-contracts/identity/auth', async original => ({
  ...(await original<object>()),
  // The whole session is the kit's to describe; who and where is all that counts here.
  sessionResponseSchema: z.object({ user: z.any(), tenant: z.any(), tenants: z.any() }),
}))

const DAY = 86_400_000
const session = (user: string, tenant: string | null, tenants = tenant ? [tenant] : []) =>
  ({
    user: { id: user },
    tenant: tenant && { id: tenant },
    tenants: tenants.map(id => ({ id })),
  }) as unknown as SessionResponse

let phone: ReturnType<typeof fakePhone>
/** What the server says of the cookie: a session, or an error it throws. */
let says: SessionResponse | Error
let seen: SessionState[]
let clear: ReturnType<typeof vi.fn<() => void>>
let back: ReturnType<typeof vi.fn<() => void>>
let logout: () => Promise<unknown>
/** Every emptying of the web cache, as it is asked for. */
let emptied: number
let emptyWebCache: () => Promise<void>
let dropCookies: ReturnType<typeof vi.fn<() => Promise<void>>>

/** The app starting: what is on the disk stays, everything in memory is new. */
function start(server: Partial<SessionServer> = {}) {
  seen = []
  emptied = 0
  clear = vi.fn()
  back = vi.fn()
  dropCookies = vi.fn(async () => {})
  return createSessionKeeper({
    origin: 'https://app.example.com',
    maxAgeMs: 7 * DAY,
    now: phone.now,
    store: createSavedStore({ ...phone, maxAgeMs: 7 * DAY, maxBytes: 1_000_000 }),
    server: {
      session: async () => {
        if (says instanceof Error) throw says
        return says
      },
      selectTenant: async id => session('ann', id, ['acme', 'globex']),
      logout: () => logout(),
      dropCookies,
      ...server,
    },
    show: state => seen.push(state),
    clear,
    emptyWebCache: () => {
      emptied++
      return emptyWebCache()
    },
    back,
  })
}
const last = () => seen.at(-1) as SessionState
const who = (state = last()) =>
  state.status === 'signed-in'
    ? `${state.session.user.id}@${state.session.tenant?.id}${state.offline ? ' offline' : ''}`
    : state.status
const saved = (state = last()) => (state.status === 'signed-in' ? state.saved : null)
const inbox = async (state = last()) => (await saved(state)?.read('inbox', z.string()))?.value
const OFFLINE = new OfflineError()
function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>(done => {
    resolve = done
  })
  return { promise, resolve }
}

beforeEach(() => {
  phone = fakePhone()
  says = session('ann', 'acme')
  logout = async () => null
  emptyWebCache = async () => {}
})

/** Ann has used the app at acme, and it holds her inbox. */
async function annWasHere() {
  await start().refresh()
  await saved()?.write('inbox', 'ann at acme')
}

describe('without a connection', () => {
  it('opens as whoever the server last said, with what they saved', async () => {
    await annWasHere()
    says = OFFLINE
    await start().refresh()
    expect(who()).toBe('ann@acme offline')
    expect(await inbox()).toBe('ann at acme')
  })

  it('opens for nobody the first time, or too long after', async () => {
    says = OFFLINE
    await start().refresh()
    expect(who()).toBe('unreachable')

    says = session('ann', 'acme')
    await annWasHere()
    phone.clock += 7 * DAY + 1
    says = OFFLINE
    await start().refresh()
    expect(who()).toBe('unreachable')
  })

  it('an app left open is not a way round the limit', async () => {
    await annWasHere()
    const keeper = start()
    await keeper.refresh()
    says = OFFLINE
    await keeper.refresh()
    expect(who()).toBe('ann@acme offline')
    const held = last()
    phone.clock += 7 * DAY + 1
    await keeper.refresh()
    expect(who()).toBe('unreachable')
    expect(clear).toHaveBeenCalled()
    expect(await inbox(held)).toBeUndefined()
    expect(phone.disk.size).toBe(0)
  })

  it('a server that is ill is not an absent one', async () => {
    await annWasHere()
    says = new ApiError(503, 'ill')
    await start().refresh()
    expect(who()).toBe('unreachable')
  })

  it('a request that fails says so at once, and one that is answered asks the server again', async () => {
    const keeper = start()
    await keeper.refresh()
    keeper.watch().offline()
    expect(who()).toBe('ann@acme offline')
    keeper.watch().answered()
    await vi.waitFor(() => expect(who()).toBe('ann@acme'))
    expect(back).toHaveBeenCalledOnce()
  })
})

describe('the server decides as soon as it can be reached', () => {
  it.each<[string, () => SessionResponse | Error, string]>([
    ['the session ended', () => new ApiError(401, 'no'), 'signed-out'],
    ['somebody else is signed in', () => session('bob', 'acme'), 'bob@acme'],
    ['the person was removed', () => session('ann', null), 'ann@undefined'],
    ['another organisation is chosen', () => session('ann', 'globex'), 'ann@globex'],
  ])('%s: what was saved is out of reach before anything new shows', async (_, now, then) => {
    await annWasHere()
    says = OFFLINE
    const keeper = start()
    await keeper.refresh()
    const held = last()
    expect(await inbox(held)).toBe('ann at acme')
    clear.mockClear()

    says = now()
    await keeper.refresh()
    expect(who()).toBe(then)
    expect(clear).toHaveBeenCalled()
    expect(await inbox(held)).toBeUndefined()
    expect(await inbox()).toBeUndefined()
    // The new one works, and is not the old one under another name.
    if (saved()) {
      await saved()?.write('inbox', then)
      expect(await inbox()).toBe(then)
      expect(await inbox(held)).toBeUndefined()
    }
    // Not merely hidden: it is off the disk, and no later start finds it.
    says = OFFLINE
    await start().refresh()
    expect(await inbox()).not.toBe('ann at acme')
  })

  it('an organisation the person left goes, one they still have stays', async () => {
    says = session('ann', 'acme', ['acme', 'globex'])
    await annWasHere()
    says = session('ann', 'globex', ['acme', 'globex'])
    await start().refresh()
    await saved()?.write('inbox', 'ann at globex')
    says = session('ann', 'globex', ['globex'])
    await start().refresh()
    expect(await inbox()).toBe('ann at globex')
    says = session('ann', 'acme', ['acme', 'globex'])
    await start().refresh()
    expect(await inbox()).toBeUndefined()
  })
})

describe('changing hands', () => {
  it('sign-out wipes before the server is told, and nothing is left for the next person', async () => {
    await annWasHere()
    const keeper = start()
    await keeper.refresh()
    const held = last()
    let onDisk = -1
    logout = async () => {
      onDisk = phone.disk.size
    }
    await keeper.signOut()
    expect(onDisk).toBe(0)
    expect(who()).toBe('signed-out')
    expect(phone.disk.size).toBe(0)

    says = session('bob', 'acme')
    await keeper.arrived()
    expect(who()).toBe('bob@acme')
    await saved(held)?.write('inbox', 'late from ann')
    expect(await inbox()).toBeUndefined()
  })

  it('sign-out without a connection still empties the phone, and drops the cookie', async () => {
    await annWasHere()
    says = OFFLINE
    const keeper = start()
    await keeper.refresh()
    logout = () => Promise.reject(OFFLINE)
    await keeper.signOut()
    expect(who()).toBe('signed-out')
    expect(dropCookies).toHaveBeenCalledOnce()
    await keeper.refresh()
    expect(who()).toBe('signed-out')
    await start().refresh()
    expect(who()).toBe('unreachable')
  })

  it('an answer to a question asked before a change is dropped', async () => {
    const slow = deferred<SessionResponse>()
    let first = true
    const keeper = start({
      session: async () => {
        if (!first) return session('bob', 'acme')
        first = false
        return slow.promise
      },
    })
    const asked = keeper.refresh()
    await keeper.arrived()
    expect(who()).toBe('bob@acme')
    slow.resolve(session('ann', 'acme'))
    await asked
    expect(who()).toBe('bob@acme')
    expect(seen.some(state => who(state).startsWith('ann'))).toBe(false)
  })

  it('a refusal to a request from before the sign-in does not sign the new person out', async () => {
    const keeper = start()
    await keeper.refresh()
    const old = keeper.watch()
    await keeper.arrived()
    old.refused()
    expect(who()).toBe('ann@acme')
    keeper.watch().refused()
    expect(who()).toBe('signed-out')
  })

  it('a switch closes the old organisation, and its last answers are not saved', async () => {
    says = session('ann', 'acme', ['acme', 'globex'])
    const keeper = start()
    await keeper.refresh()
    const acme = saved()
    const answer = deferred<string>()
    const loading = loadSaved({
      saved: acme,
      confirm: keeper.confirm,
      name: 'inbox',
      schema: z.string(),
      ask: () => answer.promise,
    })
    await keeper.selectTenant('globex')
    says = session('ann', 'globex', ['acme', 'globex'])
    // It left as acme's request and came back as globex's: the cookie had changed.
    answer.resolve('globex inbox')
    await loading
    await keeper.confirm()
    expect(who()).toBe('ann@globex')
    says = session('ann', 'acme', ['acme', 'globex'])
    await keeper.refresh()
    expect(await inbox()).toBeUndefined()
  })

  it('a switch made in a web page is noticed before the answer is saved', async () => {
    says = session('ann', 'acme', ['acme', 'globex'])
    const keeper = start()
    await keeper.refresh()
    const acme = saved()
    says = session('ann', 'globex', ['acme', 'globex'])
    await loadSaved({
      saved: acme,
      confirm: keeper.confirm,
      name: 'inbox',
      schema: z.string(),
      ask: async () => 'globex inbox',
    })
    await keeper.confirm()
    expect(who()).toBe('ann@globex')
    says = session('ann', 'acme', ['acme', 'globex'])
    await keeper.refresh()
    expect(await inbox()).toBeUndefined()
  })
})

describe('what web pages left on the phone', () => {
  /** Until everything asked of the store so far is done. */
  const settled = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
    await new Promise(resolve => setTimeout(resolve))
  }
  /** The app starts, and the server says this is who is signed in. */
  const opens = async (now: SessionResponse | Error) => {
    says = now
    const keeper = start()
    await keeper.refresh()
    await settled()
    return keeper
  }
  const both = session('ann', 'acme', ['acme', 'globex'])

  it('stays for the same person, however often the app starts or asks', async () => {
    await opens(both)
    const keeper = await opens(both)
    await keeper.refresh()
    await settled()
    expect(emptied).toBe(0)
  })

  it('stays when she changes between her own organisations, or joins one', async () => {
    await opens(session('ann', 'acme'))
    const keeper = await opens(both)
    await keeper.selectTenant('globex')
    await settled()
    expect(emptied).toBe(0)
  })

  it('goes on sign-out, though the server cannot be reached', async () => {
    const keeper = await opens(both)
    emptied = 0
    logout = () => Promise.reject(OFFLINE)
    await keeper.signOut()
    expect(emptied).toBe(1)
  })

  it.each<[string, SessionResponse | Error]>([
    ['she is removed from the organisation on screen', session('ann', 'globex')],
    ['she is removed from another one', session('ann', 'acme')],
    ['she is in none any more', session('ann', null)],
    ['somebody else is signed in', session('bob', 'acme', ['acme', 'globex'])],
    ['the session ended', new ApiError(401, 'no')],
  ])('goes when %s, while the app is open or closed', async (_, now) => {
    const keeper = await opens(both)
    emptied = 0
    says = now
    await keeper.refresh()
    await settled()
    expect(emptied).toBe(1)

    await opens(both)
    await opens(now)
    expect(emptied).toBe(1)
  })

  it('is tried again at the next start when it was cut short', async () => {
    await opens(both)
    emptyWebCache = () => new Promise(() => {})
    await opens(session('ann', 'acme'))
    emptyWebCache = async () => {}
    await opens(session('ann', 'acme'))
    expect(emptied).toBe(1)
    await opens(session('ann', 'acme'))
    expect(emptied).toBe(0)
  })

  it('is tried again when the web view would not', async () => {
    await opens(both)
    emptyWebCache = () => Promise.reject(new Error('no web view'))
    const keeper = await opens(session('ann', 'acme'))
    await keeper.refresh()
    await settled()
    expect(emptied).toBe(2)
  })
})

it('asks once for many answers, and shows nothing new when nothing changed', async () => {
  const ask = vi.fn(async () => session('ann', 'acme'))
  const keeper = start({ session: ask })
  await keeper.refresh()
  expect(await Promise.all([keeper.confirm(), keeper.confirm()])).toEqual([true, true])
  expect(ask).toHaveBeenCalledTimes(2)
  expect(seen).toHaveLength(1)
})
