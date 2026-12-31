/** Fling's pages over a fake of `/api/fling`. Who may see which fling is the server's to prove. */
import {
  errorResponse,
  type RouteTable,
  renderWithProviders,
  requestBody,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import {
  FLING_FRAME_MESSAGE,
  FLING_NOT_CONNECTED,
  type FlingStatus,
} from '@rocketflare/shared/fling/index'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation, useNavigate } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FlingPage from '@/fling/ui/FlingPage'
import FlingsPage from '@/fling/ui/FlingsPage'

const ADDRESS = 'https://fling.example.com'

const status = (patch: Partial<FlingStatus> = {}): FlingStatus => ({
  state: 'connected',
  address: ADDRESS,
  sitesDomain: 'flings.example.com',
  can: { list: true, open: true, updates: true },
  ...patch,
})

const site = (name: string, patch: object = {}) => ({
  name,
  url: `https://${name}.flings.example.com/`,
  review: true,
  owner: null,
  updatedAt: '2026-01-01T10:00:00Z',
  thumbnailAt: '2026-01-01T10:00:00Z',
  ...patch,
})

const card = (patch: object = {}) => ({
  name: 'pitch',
  title: 'The pitch',
  url: 'https://pitch.flings.example.com/',
  reviewUrl: `${ADDRESS}/review/pitch`,
  path: '/',
  review: false,
  access: 'private',
  publishedAt: '2026-01-01T10:00:00Z',
  publishedBy: null,
  thumbnailAt: null,
  ...patch,
})

const sites = (_: RequestInit | undefined, url: URL) => {
  const q = url.searchParams.get('q')
  if (url.searchParams.get('list') === 'shared') {
    return { items: [site('theirs', { owner: 'Sam Other', thumbnailAt: null })], cursor: null }
  }
  if (q) return { items: q === 'pit' ? [site('pitch')] : [], cursor: null }
  return url.searchParams.get('cursor') === 'two'
    ? { items: [site('older')], cursor: null }
    : { items: [site('pitch')], cursor: 'two' }
}

let go: (delta: number) => void
function Where() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  go = delta => void navigate(delta)
  return <output data-testid="where">{pathname + search}</output>
}
const where = () => screen.getByTestId('where').textContent

function show({ route = '/flings', me = status(), routes = {} as RouteTable } = {}) {
  const fetchMock = stubFetch({
    '/api/fling/me': me,
    '/api/fling/sites': sites,
    '/api/fling/sites/pitch': card(),
    '/api/integrations': { items: [] },
    ...routes,
  })
  const view = renderWithProviders(
    <>
      <Routes>
        <Route path="/flings" element={<FlingsPage />} />
        <Route path="/flings/:name" element={<FlingPage />} />
      </Routes>
      <Where />
    </>,
    { route }
  )
  return { ...view, fetchMock, user: userEvent.setup() }
}

const asked = (fetchMock: ReturnType<typeof stubFetch>, path: string) =>
  fetchMock.mock.calls
    .map(([input]) => String(input))
    .filter(url => new URL(url, 'http://localhost').pathname === path)

const frame = (title = 'The pitch') => screen.findByTitle<HTMLIFrameElement>(title)

const signedOut = (origin = ADDRESS) =>
  act(async () => {
    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        data: { type: FLING_FRAME_MESSAGE, state: 'signed_out' },
      })
    )
  })

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('your flings', () => {
  it('R1. lists the flings you created, with picture, links and more on request', async () => {
    const { user } = show()
    expect(await screen.findByRole('heading', { name: 'pitch' })).toBeInTheDocument()
    expect(document.querySelector('img')?.getAttribute('src')).toContain(
      '/api/fling/thumbnail?site=pitch'
    )
    expect(screen.getByRole('link', { name: 'Open pitch' })).toHaveAttribute(
      'href',
      '/flings/pitch'
    )
    expect(screen.getByRole('link', { name: 'Review pitch' })).toHaveAttribute(
      'href',
      '/flings/pitch?mode=review'
    )
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('heading', { name: 'older' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('opens the settings of a fling of yours on Fling, and offers none for one shared with you', async () => {
    const { user } = show()
    const settings = await screen.findByRole('link', { name: 'Settings for pitch on Fling' })
    expect(settings).toHaveAttribute('href', `${ADDRESS}/sites/pitch`)
    expect(settings).toHaveAttribute('target', '_blank')
    await user.click(screen.getByRole('tab', { name: 'Shared with me' }))
    expect(await screen.findByRole('heading', { name: 'theirs' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Settings for/ })).toBeNull()
  })

  it('R1. copies a fling’s link', async () => {
    const { user } = show()
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    await user.click(await screen.findByRole('button', { name: 'Copy link to pitch' }))
    expect(write).toHaveBeenCalledWith('https://pitch.flings.example.com/')
    const button = screen.getByRole('button', { name: 'Copy link to pitch' })
    await waitFor(() => expect(button).toHaveAttribute('title', 'Copied'))
    expect(screen.getByText('Copied')).toHaveAttribute('role', 'status')
  })

  it('R1. says how a fling is published when you have none', async () => {
    show({ routes: { '/api/fling/sites': { items: [], cursor: null } } })
    expect(await screen.findByText('No flings yet')).toBeInTheDocument()
    expect(screen.getByText(/ask an assistant/)).toBeInTheDocument()
  })

  it('R1. offers to try again when Fling does not answer', async () => {
    show({ routes: { '/api/fling/sites': () => errorResponse(400, 'no') } })
    expect(await screen.findByText('Fling did not answer')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('R1. says an older Fling needs updating', async () => {
    show({ me: status({ can: { list: false, open: false, updates: false } }) })
    expect(await screen.findByText(/needs updating/)).toBeInTheDocument()
  })
})

describe('shared and search', () => {
  it('R2. shows what is shared with you, whose it is, and keeps the tab in the address', async () => {
    const { user } = show()
    await user.click(await screen.findByRole('tab', { name: 'Shared with me' }))
    expect(await screen.findByRole('heading', { name: 'theirs' })).toBeInTheDocument()
    expect(screen.getByText(/From Sam Other/)).toBeInTheDocument()
    expect(where()).toBe('/flings?tab=shared')
    await user.click(screen.getByRole('link', { name: 'Open theirs' }))
    await user.click(await screen.findByRole('link', { name: 'Back to Flings' }))
    expect(where()).toBe('/flings?tab=shared')
  })

  it('R2. searches by asking the server, and says when nothing is found', async () => {
    const { user, fetchMock } = show()
    const box = await screen.findByRole('searchbox', { name: 'Search flings' })
    await user.type(box, 'pit')
    await waitFor(() => expect(where()).toBe('/flings?q=pit'))
    await waitFor(() =>
      expect(asked(fetchMock, '/api/fling/sites').at(-1)).toContain('list=mine&q=pit')
    )
    await user.type(box, 'zz')
    expect(await screen.findByText('No flings match “pitzz”')).toBeInTheDocument()
  })
})

describe('your own account', () => {
  it('R6. asks you to connect, once, and comes back to this page', async () => {
    const { user, fetchMock } = show({
      route: '/flings?tab=shared',
      me: status({ state: 'not_connected' }),
      routes: {
        'POST /api/integrations/fling/connections': { kind: 'redirect', url: 'mailto:nowhere' },
      },
    })
    expect(await screen.findByText('Connect your Fling account')).toBeInTheDocument()
    const connect = screen.getByRole('button', { name: 'Connect' })
    await waitFor(() => expect(connect).toBeEnabled())
    await user.click(connect)
    await waitFor(() =>
      expect(requestBody(fetchMock, 'POST /api/integrations/fling/connections')).toEqual({
        method: 'oauth2',
        owner: 'user',
        returnTo: '/flings?tab=shared',
      })
    )
    expect(asked(fetchMock, '/api/fling/sites')).toHaveLength(0)
  })

  it('R6. asks again when the sign-in has ended, on a fling’s own page too', async () => {
    show({ route: '/flings/pitch', me: status({ state: 'reconnect' }) })
    expect(await screen.findByRole('button', { name: 'Reconnect' })).toBeInTheDocument()
  })

  it('R6. shows the same when a call says the connection is gone', async () => {
    show({
      routes: {
        '/api/fling/sites': () => errorResponse(409, 'Connect first', FLING_NOT_CONNECTED),
      },
    })
    expect(await screen.findByText('Your sign-in to Fling has ended')).toBeInTheDocument()
  })

  it('R7. with no Fling for the workspace, says an admin adds it', async () => {
    const { fetchMock } = show({ me: status({ state: 'off', address: null }) })
    expect(await screen.findByText('Fling is not set up here')).toBeInTheDocument()
    expect(screen.getByText(/Settings → Integrations/)).toBeInTheDocument()
    expect(asked(fetchMock, '/api/fling/sites')).toHaveLength(0)
  })
})

describe('a failed sign-in', () => {
  it('R6. says it did not finish, and clears the address', async () => {
    show({ route: '/flings?integration_error=denied', me: status({ state: 'not_connected' }) })
    expect(await screen.findByRole('alert')).toHaveTextContent('did not finish connecting')
    expect(where()).toBe('/flings')
  })
})

describe('a fling inside Echo', () => {
  it('R8. fills the page with the fling, and switches between the site and its review', async () => {
    const { user } = show({ route: '/flings/pitch?path=%2Fdeck' })
    expect((await frame()).getAttribute('src')).toBe(
      '/api/fling/frame?site=pitch&path=%2Fdeck&mode=site'
    )
    const open = () => screen.getByRole('link', { name: 'Open in Fling' })
    expect(open()).toHaveAttribute('href', 'https://pitch.flings.example.com/')
    expect(open()).toHaveAttribute('rel', 'noreferrer')

    await user.click(screen.getByRole('button', { name: 'Review' }))
    await waitFor(() => expect(where()).toBe('/flings/pitch?path=%2Fdeck&mode=review'))
    expect((await frame()).getAttribute('src')).toContain('mode=review')
    expect(open()).toHaveAttribute('href', `${ADDRESS}/review/pitch`)
    expect(localStorage.getItem('echo.flingMode')).toBe('review')

    await user.click(screen.getByRole('button', { name: 'Site' }))
    await waitFor(() => expect(where()).toBe('/flings/pitch?path=%2Fdeck'))
    expect((await frame()).getAttribute('src')).toContain('mode=site')
  })

  it('R8. remembers review, and lets the address ask for it', async () => {
    localStorage.setItem('echo.flingMode', 'review')
    const first = show({ route: '/flings/pitch' })
    expect((await frame()).getAttribute('src')).toContain('mode=review')
    first.unmount()

    localStorage.setItem('echo.flingMode', 'site')
    show({ route: '/flings/pitch?mode=review' })
    expect((await frame()).getAttribute('src')).toContain('mode=review')
  })

  it('R8. changes the address without adding to history', async () => {
    const { user } = show()
    await user.click(await screen.findByRole('link', { name: 'Open pitch' }))
    await user.click(await screen.findByRole('button', { name: 'Review' }))
    await waitFor(() => expect(where()).toBe('/flings/pitch?mode=review'))
    await act(async () => go(-1))
    expect(where()).toBe('/flings')
  })

  it('R8. offers no switch for a fling without review', async () => {
    show({
      route: '/flings/pitch?mode=review',
      routes: { '/api/fling/sites/pitch': card({ reviewUrl: null }) },
    })
    expect((await frame()).getAttribute('src')).toContain('mode=site')
    expect(screen.queryByRole('group', { name: 'View' })).toBeNull()
  })

  it('R8. says the same of a fling that is missing or not yours', async () => {
    show({ route: '/flings/secret' })
    expect(await screen.findByText("You can't open this fling")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to Flings' })).toHaveAttribute('href', '/flings')
    expect(document.querySelector('iframe')).toBeNull()
  })

  it('R8. reloads once when the frame is signed out, then offers Fling itself', async () => {
    show({ route: '/flings/pitch' })
    const first = await frame()
    await signedOut('https://elsewhere.example.com')
    expect(await frame()).toBe(first)

    await signedOut()
    const second = await frame()
    expect(second).not.toBe(first)

    await signedOut()
    expect(await screen.findByText('This fling cannot be shown here.')).toBeInTheDocument()
    expect(document.querySelector('iframe')).toBeNull()
    expect(screen.getAllByRole('link', { name: 'Open in Fling' })).toHaveLength(2)
  })

  it('R8. draws no frame for a Fling that cannot be shown inside another page', async () => {
    show({
      route: '/flings/pitch',
      me: status({ can: { list: true, open: false, updates: false } }),
    })
    expect(await screen.findByText(/cannot show its flings inside Echo/)).toBeInTheDocument()
    expect(document.querySelector('iframe')).toBeNull()
  })
})
