/**
 * Search, on screen: a result opens at the message itself, wherever the reader already is; a person
 * opens the direct message with them; messaging's commands are in ⌘K. What may be FOUND is the
 * server's to prove.
 */
import {
  errorResponse,
  IDS,
  makeSession,
  makeTenant,
  type RouteTable,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { globalSearchUiEngine } from '@rocketflare/plugin-global-search/ui'
import { channelHref, messageHref, personHref } from '@rocketflare/shared/search/index'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Suspense } from 'react'
import { type NavigateFunction, Route, Routes, useLocation, useNavigate } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ChannelsPage from '@/messaging/ui/channels/ChannelsPage'
import { messagingUi } from '@/messaging/ui/index'
import { MARK_MS } from '@/messaging/ui/search/useLinkedMessage'
import { API, BASE, CHANNEL, channel, message, page, reply, rootWith, SAM, uuid } from './harness'

const Trigger = globalSearchUiEngine.header[0]?.Component as React.ComponentType
const DM = uuid(900_002)

let go: NavigateFunction
function Probe() {
  go = useNavigate()
  const { pathname, search } = useLocation()
  return <output data-testid="location">{pathname + search}</output>
}

function show({
  route = channelHref(CHANNEL),
  routes = {} as RouteTable,
  items = [message(1), message(2), message(3)],
  replies = [] as ReturnType<typeof reply>[],
} = {}) {
  const dm = channel({ id: DM, kind: 'dm', name: null, people: [SAM] })
  const fetchMock = stubFetch({
    [`GET ${API}/channels`]: { items: [channel()] },
    [`GET ${BASE}`]: channel(),
    [`GET ${BASE}/messages`]: (_: RequestInit | undefined, url: URL) =>
      url.searchParams.get('around') === '2'
        ? page(items)
        : url.searchParams.get('around') === '1'
          ? { ...page([message(1, { body: 'from long ago' })]), hasNewer: true }
          : page(items),
    [`GET ${BASE}/changes`]: { items: [], rev: 0, reset: false },
    [`POST ${BASE}/read`]: () => new Response(null, { status: 204 }),
    ...(items[0] && {
      [`GET ${BASE}/messages/${items[0].id}/thread`]: { ...page(replies), root: items[0] },
      [`POST ${BASE}/messages/${items[0].id}/thread/read`]: () =>
        new Response(null, { status: 204 }),
    }),
    [`POST ${API}/direct-messages`]: dm,
    [`GET ${API}/channels/${DM}`]: dm,
    [`GET ${API}/channels/${DM}/messages`]: page([]),
    [`GET ${API}/channels/${DM}/changes`]: { items: [], rev: 0, reset: false },
    ...routes,
  })
  const base = makeSession()
  renderWithProviders(
    <>
      <Suspense fallback={null}>
        <Trigger />
      </Suspense>
      <Routes>
        <Route path="/channels" element={<ChannelsPage />} />
        <Route path="/channels/:channelId" element={<ChannelsPage />} />
      </Routes>
      <Probe />
    </>,
    { route, session: { ...base, tenant: makeTenant({ role: 'member' }) } }
  )
  const posted = () =>
    fetchMock.mock.calls.filter(
      ([input, init]) => init?.method === 'POST' && String(input).endsWith('/direct-messages')
    )
  return { fetchMock, posted }
}

const to = (href: string) => act(async () => void go(href))
const location = () => screen.getByTestId('location').textContent
const marked = () => document.querySelector('[data-target]')
const announced = () => screen.getByTestId('linked-announcer')
const at = (seq: number) => messageHref({ channelId: CHANNEL, rootId: null, seq })

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('search on screen', () => {
  it('R2: a message chosen in ⌘K opens at the message itself, marked and said', async () => {
    const hit = {
      kind: 'messaging-message',
      title: '#general',
      snippet: 'message 2',
      ref: uuid(2),
      href: at(2),
      provider: 'messaging:messages',
      score: 1,
    }
    show({
      route: '/channels',
      routes: {
        '/api/global-search': {
          items: [hit],
          semantic: 'used',
          degraded: [],
          ranking: { method: 'rrf', k: 60, lists: 1, rerank: { applied: false } },
        },
        '/api/global-search/providers': {
          providers: [
            {
              id: 'messaging:messages',
              label: 'Messages',
              kinds: [{ kind: 'messaging-message', label: 'Messages', badge: 'message' }],
            },
          ],
        },
      },
    })
    const user = userEvent.setup()
    await screen.findByRole('button', { name: 'Search' })
    await user.keyboard('{Meta>}k{/Meta}')
    await user.type(await screen.findByRole('combobox', { name: 'Search everything' }), 'mess')
    await user.click(await screen.findByRole('option', { name: /#general/ }))
    await waitFor(() => expect(marked()).toHaveTextContent('message 2'))
    expect(location()).toBe(at(2))
    expect(marked()).toHaveAttribute('aria-current', 'location')
    expect(announced()).toHaveTextContent('Linked message from Sam Other: message 2')
  })

  it('R2: in the channel already open, a far-up message is loaded, scrolled to and marked', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return this.hasAttribute('data-target') ? 240 : 0
    })
    show({ items: [message(8), message(9)] })
    await screen.findByText('message 9')
    expect(marked()).toBeNull()
    await to(at(1))
    await waitFor(() => expect(marked()).toHaveTextContent('from long ago'))
    await waitFor(() => expect(screen.getByTestId('message-scroll').scrollTop).toBe(240))
  })

  it('R2: the mark fades after a moment, and choosing the same result again brings it back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    show({ route: at(2) })
    await waitFor(() => expect(marked()).toHaveTextContent('message 2'))
    await act(() => vi.advanceTimersByTimeAsync(MARK_MS))
    expect(marked()).toBeNull()
    expect(announced()).toHaveTextContent('')
    await to(at(2))
    await waitFor(() => expect(marked()).toHaveTextContent('message 2'))
    expect(announced()).toHaveTextContent('message 2')
  })

  it('R2: a reply opens in its thread, and another one is marked in the thread already open', async () => {
    const root = rootWith(2)
    show({ items: [root], replies: [reply(2), reply(3)] })
    await screen.findByText('the original')
    const open = (seq: number) => to(messageHref({ channelId: CHANNEL, rootId: root.id, seq }))
    await open(2)
    const panel = await screen.findByRole('complementary', { name: 'Thread' })
    await within(panel).findByText('reply 2')
    await waitFor(() => expect(marked()).toHaveTextContent('reply 2'))
    await open(3)
    await waitFor(() => expect(marked()).toHaveTextContent('reply 3'))
    expect(document.querySelectorAll('[data-target]')).toHaveLength(1)
  })

  it('R2: a person opens the direct message with them, and Back does not open it again', async () => {
    const { posted } = show()
    await screen.findByText('message 3')
    await to(personHref(SAM.id))
    await waitFor(() => expect(location()).toBe(channelHref(DM)))
    expect(JSON.parse(String(posted()[0]?.[1]?.body))).toEqual({ userIds: [SAM.id] })
    await act(async () => void go(-1))
    expect(location()).toBe(channelHref(CHANNEL))
    expect(posted()).toHaveLength(1)
  })

  it('R2: yourself is said calmly, and nothing is started', async () => {
    const { posted } = show({ route: personHref(IDS.user) })
    expect(await screen.findByText(/That is you/)).toBeVisible()
    expect(posted()).toHaveLength(0)
  })

  it('R2: someone who is gone is said calmly', async () => {
    show({
      route: personHref(SAM.id),
      routes: {
        [`POST ${API}/direct-messages`]: () =>
          errorResponse(400, 'Only members of this workspace can be added', 'unknown_person'),
      },
    })
    expect(await screen.findByText('That person is no longer in this workspace.')).toBeVisible()
    expect(screen.queryByText('Only members of this workspace can be added')).toBeNull()
  })

  it('R2: ⌘K offers to browse, create and message', async () => {
    const commands = messagingUi.extensions?.['global-search.commands'] as {
      label: string
      to: string
    }[]
    expect(commands.map(c => [c.label, c.to])).toEqual([
      ['Browse channels', '/channels?view=browse'],
      ['Create channel', '/channels?view=new'],
      ['New direct message', '/channels?view=dm'],
    ])
  })
})
