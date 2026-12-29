/**
 * The whole app as a guest has it: what the shell draws, where an address typed by hand lands, and that
 * nothing is asked for which the server refuses a guest.
 */
import {
  IDS,
  makeSession,
  makeTenant,
  paged,
  type RouteTable,
  rulesFor,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { Channel } from '@rocketflare/shared/channels/index'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/ui/App'
import { channel, uuid } from '../../messaging/ui/harness'

/** What a confined role reaches, and the public addresses. */
const OPEN_TO_GUESTS = [
  '/auth/session',
  '/auth/methods',
  '/auth/logout',
  '/api/invite',
  '/api/health',
  '/api/policies',
  '/api/messaging',
  '/api/me',
  '/api/notifications',
  '/api/uploads',
  '/api/files',
]
const FEATURES = ['knowledge-facts', 'mcp', 'integrations']

const DEALS = channel({
  id: uuid(1),
  kind: 'private',
  name: 'deals',
  guestIds: [IDS.user],
})

function guestSession() {
  const tenant = makeTenant({ role: 'guest' })
  return makeSession({
    tenant,
    tenants: [tenant],
    features: FEATURES,
    permissions: rulesFor('guest', false, FEATURES),
    domains: ['messaging', 'ask-echo'],
    canCreateTenant: false,
    tenancyMode: 'single',
  })
}

function open(path: string, mine: Channel[] = [DEALS], routes: RouteTable = {}) {
  let session = guestSession()
  const fetch = stubFetch({
    '/auth/session': () => session,
    '/api/health': { status: 'ok', version: '1.2.3', env: 'production' },
    '/api/messaging/channels': { items: mine },
    [`/api/messaging/channels/${DEALS.id}`]: DEALS,
    [`/api/messaging/channels/${DEALS.id}/messages`]: {
      items: [],
      hasOlder: false,
      hasNewer: false,
      rev: 0,
    },
    [`/api/messaging/channels/${DEALS.id}/members`]: { items: [] },
    '/api/messaging/blocks': { items: [] },
    '/api/messaging/mentions/unread': { unreadCount: 0 },
    '/api/messaging/mentions': { ...paged([]), unreadCount: 0 },
    '/api/notifications': paged([]),
    '/api/notifications/unread-count': { count: 0 },
    ...routes,
  })
  window.history.pushState({}, '', path)
  render(<App />)
  const asked = () => fetch.mock.calls.map(([url]) => new URL(String(url), 'http://x').pathname)
  return { asked, user: userEvent.setup(), signIn: () => (session = guestSession()) }
}

const refused = (paths: string[]) =>
  paths.filter(path => !OPEN_TO_GUESTS.some(one => path === one || path.startsWith(`${one}/`)))
const nav = () => within(screen.getByRole('navigation', { name: 'Main' }))
const WAIT = { timeout: 5000 }

beforeEach(() => {
  window.innerWidth = 1440
  vi.stubGlobal(
    'WebSocket',
    class {
      send() {}
      close() {}
    }
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('a guest’s app', () => {
  it('R3: the panel holds their conversations, mentions and New direct message alone', async () => {
    const { asked, user } = open(`/channels/${DEALS.id}`)
    await screen.findByRole('heading', { name: 'deals' }, WAIT)
    expect(await nav().findByRole('link', { name: /deals/ })).toBeVisible()
    const names = nav()
      .getAllByRole('link')
      .map(link => link.getAttribute('aria-label') ?? link.textContent)
    expect(names).toEqual(['Mentions', expect.stringContaining('deals'), 'New direct message'])
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull()
    await user.keyboard('{Meta>}k{/Meta}')
    await user.keyboard('{Control>}k{/Control}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(refused(asked())).toEqual([])
  })

  it.each([
    '/search?q=x',
    '/documents',
    `/documents/${uuid(3)}`,
    '/settings?tab=people',
    '/agents',
    '/activity',
    '/ask-echo',
    `/ask-echo/of/${uuid(4)}`,
    `/said/${uuid(5)}`,
    '/my-connections',
    '/channels?view=browse',
    '/channels?view=new',
    '/admin/users',
    '/no-such-page',
    `/channels/${DEALS.id}/settings`,
    '/home',
  ])('R3: %s typed by hand lands in their channel, asking nothing refused', async path => {
    const { asked } = open(path)
    expect(await screen.findByRole('heading', { name: 'deals' }, WAIT)).toBeVisible()
    expect(window.location.pathname).toBe(`/channels/${DEALS.id}`)
    expect(refused(asked())).toEqual([])
  })

  it('R3: in no channel they are told so, and who to ask', async () => {
    const { asked } = open('/', [])
    expect(await screen.findByText('You are not in any channel now', {}, WAIT)).toBeVisible()
    expect(screen.getByText(/ask whoever invited you/)).toBeVisible()
    expect(screen.queryByRole('link', { name: /Create|Browse|Join/ })).toBeNull()
    expect(refused(asked())).toEqual([])
  })

  it('R4: their account asks for nothing refused, and says they use the browser', async () => {
    const { asked, user } = open('/profile')
    expect(await screen.findByText(/Guests use Echo in the browser/, {}, WAIT)).toBeVisible()
    expect(await screen.findByLabelText('Name', {}, WAIT)).toBeVisible()
    expect(screen.queryByLabelText(/Avatar URL/)).toBeNull()
    expect(document.querySelector('input[type=file]')).toBeNull()
    await user.click(screen.getByRole('tab', { name: 'Sign-in and security' }))
    expect(await screen.findByRole('button', { name: 'Sign out everywhere' }, WAIT)).toBeVisible()
    expect(screen.queryByText('Sign-in methods')).toBeNull()
    await user.click(screen.getByRole('tab', { name: 'Privacy' }))
    expect(await screen.findByText("People you've blocked", {}, WAIT)).toBeVisible()
    expect(refused(asked())).toEqual([])
    expect(asked()).not.toContain('/api/messaging/echo-always')
  })

  it('R3: signing in to a phone or desktop app says to use the browser', async () => {
    const { asked } = open('/native/confirm?redirect_uri=echo://x&challenge=c&state=s')
    expect(
      await screen.findByRole('heading', { name: 'Use Echo in the browser' }, WAIT)
    ).toBeVisible()
    expect(refused(asked())).toEqual([])
  })
})

describe('accepting', () => {
  it('R2: says what a guest gets, and lands in the channel they were invited to', async () => {
    const token = 'tok'
    const session = guestSession()
    const { asked, user } = open(`/invite/${token}`, [DEALS], {
      [`/api/invite/${token}`]: {
        email: session.user.email,
        role: 'guest',
        status: 'pending',
        tenant: { name: 'Acme', slug: 'acme' },
        invitedByName: 'Sam Other',
        expiresAt: '2030-01-01T00:00:00.000Z',
      },
      [`POST /api/invite/${token}/accept`]: session,
    })
    expect(await screen.findByText(/As a guest you can read and write/, {}, WAIT)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Accept invitation' }))
    await waitFor(() => expect(window.location.pathname).toBe(`/channels/${DEALS.id}`), WAIT)
    expect(refused(asked())).toEqual([])
  })
})
