/** The welcome page at `/home`, and `/`, which sends a person on. */
import {
  errorResponse,
  IDS,
  makeSession,
  paged,
  type RouteTable,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { Channel } from '@rocketflare/shared/channels/index'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation, useNavigationType } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rememberConversation } from '@/messaging/ui/channels/lastConversation'
import Landing from '@/messaging/ui/home/Landing'
import Home from '@/messaging/ui/home/WelcomePage'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const API = '/api/messaging'
const TENANT = IDS.tenant

function channel(n: number, over: Partial<Channel> = {}): Channel {
  return {
    id: id(n),
    kind: 'public',
    name: `channel-${n}`,
    createdByUserId: IDS.user,
    createdAt: new Date('2026-03-03T12:00:00Z'),
    isMember: true,
    canRemoveMembers: false,
    lastSeq: 0,
    lastReadSeq: 0,
    unread: false,
    unreadMentions: 0,
    canMentionChannel: true,
    notify: 'mentions',
    withEcho: false,
    people: [],
    ...over,
  }
}

const listed = (n: number, isMember: boolean) => ({
  id: id(n),
  name: `channel-${n}`,
  createdAt: new Date('2026-03-03T12:00:00Z'),
  isMember,
  memberCount: n,
})

function Location() {
  const { pathname } = useLocation()
  const type = useNavigationType()
  return <output data-testid="location">{`${type} ${pathname}`}</output>
}

function show(route: string, routes: RouteTable = {}, mine: Channel[] = []) {
  stubFetch({
    [`${API}/channels`]: { items: mine },
    [`${API}/channels/browse`]: paged([]),
    ...routes,
  })
  renderWithProviders(
    <>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/home" element={<Home />} />
        <Route path="/channels/:channelId" element={<p>a conversation</p>} />
      </Routes>
      <Location />
    </>,
    { route, session: makeSession() }
  )
  return userEvent.setup()
}

const at = (where: string) =>
  waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(where))
const welcome = () => screen.queryByRole('heading', { name: /^Welcome to/ })

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the welcome page', () => {
  it('R4: welcomes to the workspace, lists public channels and offers both ways to start', async () => {
    show('/home', { [`${API}/channels/browse`]: paged([listed(1, false), listed(2, true)]) })
    expect(welcome()).toHaveTextContent(`Welcome to ${makeSession().tenant?.name}`)
    expect(await screen.findByRole('button', { name: 'Join channel-1' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Join channel-2' })).not.toBeInTheDocument()
    expect(screen.getByText('Joined')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Create a channel' })).toHaveAttribute(
      'href',
      '/channels?view=new'
    )
    expect(screen.getByRole('link', { name: 'Start a direct message' })).toHaveAttribute(
      'href',
      '/channels?view=dm'
    )
    // None of the kit's dashboard.
    for (const name of [/Good (morning|afternoon|evening)/, 'Team', 'Shortcuts', 'Recent activity'])
      expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument()
  })

  it('R4: joining a channel opens it', async () => {
    const user = show('/home', {
      [`${API}/channels/browse`]: paged([listed(1, false)]),
      [`POST ${API}/channels/${id(1)}/join`]: channel(1),
    })
    await user.click(await screen.findByRole('button', { name: 'Join channel-1' }))
    await at(`PUSH /channels/${id(1)}`)
  })

  it('R4: says so when there are no public channels yet', async () => {
    show('/home')
    expect(await screen.findByText('No public channels yet')).toBeInTheDocument()
  })

  it('R4: a list that fails to load can be tried again', async () => {
    let failing = true
    const user = show('/home', {
      [`${API}/channels/browse`]: () =>
        failing ? errorResponse(500, 'Broke') : paged([listed(1, false)]),
    })
    const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 5000 })
    failing = false
    await user.click(retry)
    expect(await screen.findByRole('button', { name: 'Join channel-1' })).toBeInTheDocument()
  })
})

describe('the landing', () => {
  const mine = [channel(1), channel(2), channel(3, { unread: true })]

  it('R6: opens the last conversation, replacing the entry and never drawing the welcome', async () => {
    rememberConversation(TENANT, IDS.user, id(1))
    rememberConversation(TENANT, IDS.user, id(2))
    show('/', {}, mine)
    expect(welcome()).not.toBeInTheDocument()
    await at(`REPLACE /channels/${id(2)}`)
  })

  it('R6: skips a remembered conversation the person is no longer in', async () => {
    rememberConversation(TENANT, IDS.user, id(1))
    rememberConversation(TENANT, IDS.user, id(9))
    show('/', {}, mine)
    await at(`/channels/${id(1)}`)
  })

  it('R6: keeps each workspace and person apart', async () => {
    rememberConversation(IDS.otherTenant, IDS.user, id(2))
    rememberConversation(TENANT, id(77), id(2))
    show('/', {}, mine)
    // Nothing of their own remembered: the unread one.
    await at(`/channels/${id(3)}`)
  })

  it('R6: still lands when storage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    show('/', {}, [channel(1)])
    await at(`/channels/${id(1)}`)
  })

  it('R6: only someone in no conversation lands on the welcome page', async () => {
    show('/')
    await at('REPLACE /home')
    expect(welcome()).toBeInTheDocument()
  })
})
