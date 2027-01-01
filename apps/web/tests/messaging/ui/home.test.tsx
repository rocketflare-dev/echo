/** Home at `/home`, the welcome for someone in no channel, and `/`, which sends a person on. */
import {
  errorResponse,
  IDS,
  makeSession,
  makeTenant,
  paged,
  type RouteTable,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { Channel } from '@rocketflare/shared/channels/index'
import {
  type Home as HomeData,
  type HomeItem,
  MESSAGING_HOME_ENTITY,
  type WaitingCard,
} from '@rocketflare/shared/home/index'
import { MESSAGING_MENTIONS_ENTITY } from '@rocketflare/shared/messaging/index'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation, useNavigationType } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rememberConversation } from '@/messaging/ui/channels/lastConversation'
import { UNDO_MS } from '@/messaging/ui/home/HomeRow'
import Landing from '@/messaging/ui/home/Landing'
import { noteForHome } from '@/messaging/ui/home/live'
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

const sam = { id: id(50), name: 'Sam Other', email: 's@example.test', avatarUrl: null }
function item(n: number, over: Partial<HomeItem> = {}): HomeItem {
  return {
    kind: 'asked',
    channelId: id(1),
    messageId: id(100 + n),
    rootId: null,
    seq: n,
    author: sam,
    text: `words ${n}`,
    sentAt: new Date('2026-03-03T12:00:00Z'),
    ...over,
  }
}
const homeOf = (over: Partial<HomeData> = {}): HomeData => ({
  reading: true,
  readingAllowed: true,
  needsYou: [],
  promised: [],
  waiting: [],
  waitingForSomeone: { items: [], more: false },
  ...over,
})

function Location() {
  const { pathname } = useLocation()
  const type = useNavigationType()
  return <output data-testid="location">{`${type} ${pathname}`}</output>
}

function show(
  route: string,
  routes: RouteTable = {},
  mine: Channel[] = [],
  role: 'member' | 'guest' = 'member'
) {
  const fetchMock = stubFetch({
    [`${API}/home`]: homeOf(),
    [`${API}/channels`]: { items: mine },
    [`${API}/channels/browse`]: paged([]),
    ...routes,
  })
  const view = renderWithProviders(
    <>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/home" element={<Home />} />
        <Route path="/channels/:channelId" element={<p>a conversation</p>} />
      </Routes>
      <Location />
    </>,
    { route, session: makeSession({ tenant: makeTenant({ role }) }) }
  )
  const calls = (method: string, path: string) =>
    fetchMock.mock.calls.filter(
      ([url, init]) =>
        (init?.method ?? 'GET') === method && new URL(String(url), 'http://x').pathname === path
    )
  return Object.assign(userEvent.setup(), { ...view, calls })
}

const at = (where: string) =>
  waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(where))
const welcome = () => screen.queryByRole('heading', { name: /^Welcome to/ })

afterEach(() => {
  localStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the welcome page', () => {
  it('R4: welcomes to the workspace, lists public channels and offers both ways to start', async () => {
    show('/home', { [`${API}/channels/browse`]: paged([listed(1, false), listed(2, true)]) })
    expect(await screen.findByRole('heading', { name: /^Welcome to/ })).toHaveTextContent(
      `Welcome to ${makeSession().tenant?.name}`
    )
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
    expect(await screen.findByRole('heading', { name: /^Welcome to/ })).toBeInTheDocument()
  })

  const unread = [channel(1), channel(2, { unread: true })]

  it('R1: opens Home when something there needs the person', async () => {
    show('/', { [`${API}/home`]: homeOf({ needsYou: [item(1)] }) }, unread)
    await at('REPLACE /home')
    expect(await screen.findByRole('region', { name: 'Needs you' })).toBeInTheDocument()
  })

  it('R1: opens the last conversation when nothing needs them, whatever else Home holds', async () => {
    show('/', { [`${API}/home`]: homeOf({ waiting: [item(1, { kind: 'waiting' })] }) }, unread)
    await at(`REPLACE /channels/${id(2)}`)
  })

  it('R1: a Home that fails keeps nobody out', async () => {
    show('/', { [`${API}/home`]: () => errorResponse(500, 'Broke') }, unread)
    await at(`/channels/${id(2)}`)
  })

  it('R1: a slow Home keeps nobody out', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    show('/', { [`${API}/home`]: () => new Promise<never>(() => {}) }, unread)
    expect(screen.getByTestId('location')).toHaveTextContent('POP /')
    await act(async () => void (await vi.advanceTimersByTimeAsync(1600)))
    await at(`REPLACE /channels/${id(2)}`)
  })

  it('R1: a guest goes to their conversation and Home is never asked for', async () => {
    const user = show('/', {}, unread, 'guest')
    await at(`/channels/${id(2)}`)
    expect(user.calls('GET', `${API}/home`)).toEqual([])
  })

  it('R1: a guest at /home is sent on, and Home is never asked for', async () => {
    const user = show('/home', {}, unread, 'guest')
    await at(`/channels/${id(2)}`)
    expect(user.calls('GET', `${API}/home`)).toEqual([])
  })
})

describe('Home', () => {
  const mine = [channel(1), channel(2, { kind: 'dm', name: null, people: [sam] })]
  const full = homeOf({
    needsYou: [
      item(1),
      item(2, { kind: 'mention', rootId: id(7) }),
      item(3, { kind: 'direct', channelId: id(2) }),
    ],
    promised: [item(4, { kind: 'promise' })],
    waiting: [item(5, { kind: 'waiting' })],
  })
  const section = async (name: string) => within(await screen.findByRole('region', { name }))
  const row = async (text: string) =>
    within((await screen.findByText(text)).closest('li') as HTMLElement)
  const done = { [`PUT ${API}/home/items`]: () => new Response(null, { status: 204 }) }

  it('R1: says who, where, why and leads to the message', async () => {
    show('/home', { [`${API}/home`]: full }, mine)
    const needs = await section('Needs you')
    expect(needs.getAllByRole('listitem')).toHaveLength(3)
    expect((await row('words 1')).getByText('Asks you')).toBeInTheDocument()
    expect((await row('words 1')).getByText('# channel-1')).toBeInTheDocument()
    expect((await row('words 1')).getByText('Sam Other')).toBeInTheDocument()
    expect((await row('words 1')).getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      `/channels/${id(1)}?message=1`
    )
    expect((await row('words 2')).getByText('Mentions you')).toBeInTheDocument()
    expect((await row('words 2')).getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      `/channels/${id(1)}?thread=${id(7)}&message=2`
    )
    expect((await row('words 3')).getByText('Unread message')).toBeInTheDocument()
    expect((await row('words 3')).getByText('Direct message')).toBeInTheDocument()
    await section('You said you would')
    await section('Waiting on others')
    expect(screen.getByText('3 things need you.')).toBeInTheDocument()
  })

  it('R2: says only the reader sees it, and where to turn reading off', async () => {
    show('/home', { [`${API}/home`]: full }, mine)
    expect(await screen.findByText(/Only you see this page/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Choose what Echo reads' })).toHaveAttribute(
      'href',
      '/profile?tab=privacy'
    )
  })

  it('R5: where the workspace turned reading off it says so, and offers no switch', async () => {
    show('/home', { [`${API}/home`]: homeOf({ reading: false, readingAllowed: false }) }, mine)
    expect(await screen.findByText(/Your workspace has turned this off/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Turn reading on' })).not.toBeInTheDocument()
  })

  it('R5: with reading off shows what needs no reading and offers to turn it on', async () => {
    show(
      '/home',
      { [`${API}/home`]: homeOf({ reading: false, needsYou: [item(1, { kind: 'mention' })] }) },
      mine
    )
    await section('Needs you')
    expect(screen.getByText(/Echo is not reading your conversations/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Turn reading on' })).toHaveAttribute(
      'href',
      '/profile?tab=privacy'
    )
  })

  it('R1: draws no empty section, and says so kindly when there is nothing', async () => {
    show('/home', {}, mine)
    expect(await screen.findByText(/all caught up/)).toBeInTheDocument()
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('R1: Done leaves Undo in its place, and a stale answer does not bring it back', async () => {
    const user = show('/home', { [`${API}/home`]: full, ...done }, mine)
    await user.click((await row('words 1')).getByRole('button', { name: 'Done' }))
    expect(screen.queryByText('words 1')).not.toBeInTheDocument()
    const needs = await section('Needs you')
    expect(within(needs.getAllByRole('listitem')[0]).getByText('Done.')).toBeInTheDocument()
    await waitFor(() => expect(user.calls('GET', `${API}/home`).length).toBeGreaterThan(1))
    expect(screen.queryByText('words 1')).not.toBeInTheDocument()
    const [, init] = user.calls('PUT', `${API}/home/items`)[0]
    expect(JSON.parse(String(init?.body))).toEqual({
      kind: 'asked',
      messageId: id(101),
      done: true,
    })
    await user.click(needs.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('words 1')).toBeInTheDocument()
    expect(screen.queryByText('Done.')).not.toBeInTheDocument()
    expect(JSON.parse(String(user.calls('PUT', `${API}/home/items`)[1][1]?.body))).toMatchObject({
      done: false,
    })
  })

  it('R1: Undo goes after a while, and the item stays gone', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = show('/home', { [`${API}/home`]: homeOf({ needsYou: [item(1)] }), ...done }, mine)
    await act(async () => void (await vi.advanceTimersByTimeAsync(50)))
    const button = (await row('words 1')).getByRole('button', { name: 'Done' })
    act(() => button.click())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled())
    await act(async () => void (await vi.advanceTimersByTimeAsync(UNDO_MS + 100)))
    expect(screen.queryByText('Done.')).not.toBeInTheDocument()
    expect(screen.queryByText('words 1')).not.toBeInTheDocument()
    expect(screen.getByText(/all caught up/)).toBeInTheDocument()
    expect(user.calls('PUT', `${API}/home/items`)).toHaveLength(1)
  })

  it('R1: a Done that does not save comes back and says so', async () => {
    const user = show(
      '/home',
      { [`${API}/home`]: full, [`PUT ${API}/home/items`]: () => errorResponse(500, 'Broke') },
      mine
    )
    await user.click((await row('words 1')).getByRole('button', { name: 'Done' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("That didn't save")
    expect(screen.getByText('words 1')).toBeInTheDocument()
  })

  it('R1: a nudge of its own or of mentions reads it again, a channel message does not', async () => {
    const view = show('/home', { [`${API}/home`]: full }, mine)
    await section('Needs you')
    const asked = () => view.calls('GET', `${API}/home`).length
    const before = asked()
    const hear = (payload: object) =>
      act(async () => {
        noteForHome(
          { type: 'entity.changed', payload },
          { queryClient: view.queryClient, userId: IDS.user }
        )
      })
    await hear({
      entity: 'messaging:channels',
      arrived: { channelId: id(1), seq: 9, authorId: sam.id },
    })
    expect(asked()).toBe(before)
    await hear({ entity: MESSAGING_MENTIONS_ENTITY })
    await waitFor(() => expect(asked()).toBe(before + 1))
    await act(() => view.queryClient.invalidateQueries({ queryKey: [MESSAGING_HOME_ENTITY] }))
    expect(asked()).toBe(before + 2)
  })
})

describe('Waiting for someone', () => {
  const mine = [channel(1)]
  const card = (n: number, over: Partial<WaitingCard> = {}): WaitingCard => ({
    channelId: id(1),
    messageId: id(200 + n),
    rootId: null,
    seq: n,
    app: { id: id(70), name: 'Gantry', pictureUrl: null },
    source: 'acme/shop',
    title: `card ${n}`,
    sentAt: new Date(Date.now() - 3 * 24 * 3_600_000),
    ...over,
  })
  const holding = (items: WaitingCard[], more = false, over: Partial<HomeData> = {}) => ({
    [`${API}/home`]: homeOf({ waitingForSomeone: { items, more }, ...over }),
  })
  const section = async () =>
    within(await screen.findByRole('region', { name: 'Waiting for someone' }))

  it('R7: says what, where and how long, leads to the message, and offers no Done', async () => {
    show('/home', holding([card(1), card(2, { rootId: id(7), source: null })]), mine)
    const list = await section()
    const [first, second] = list.getAllByRole('listitem')
    for (const words of ['acme/shop', 'card 1', 'Gantry', '# channel-1', '3d ago'])
      expect(within(first).getByText(words, { exact: false })).toBeInTheDocument()
    expect(within(first).getByRole('link', { name: 'Open card 1' })).toHaveAttribute(
      'href',
      `/channels/${id(1)}?message=1`
    )
    expect(within(second).getByRole('link')).toHaveAttribute(
      'href',
      `/channels/${id(1)}?thread=${id(7)}&message=2`
    )
    expect(list.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText(/all caught up/)).not.toBeInTheDocument()
  })

  it('R7: is there with reading off, and says when there are more than it lists', async () => {
    show('/home', holding([card(1), card(2)], true, { reading: false }), mine)
    const list = await section()
    expect(list.getByText('2+')).toBeInTheDocument()
    expect(screen.getByText(/the 2 oldest/)).toBeInTheDocument()
  })

  it('R7: goes when the app settles it, without a reload', async () => {
    let items = [card(1)]
    const view = show(
      '/home',
      { [`${API}/home`]: () => homeOf({ waitingForSomeone: { items, more: false } }) },
      mine
    )
    await section()
    items = []
    await act(() => view.queryClient.invalidateQueries({ queryKey: [MESSAGING_HOME_ENTITY] }))
    expect(await screen.findByText(/all caught up/)).toBeInTheDocument()
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('R7: alone, it does not take the reader away from their conversation', async () => {
    show('/', holding([card(1)]), mine)
    await at(`REPLACE /channels/${id(1)}`)
  })
})
