/**
 * Pins the app's edit to kit-ui's `WebSocketProvider`: events sent while the socket was down are
 * lost, so a query marked `meta: { refetchOnSocketOpen: true }` is refetched when one opens, and no
 * other query is; and events that come faster than a refetch takes never cancel it. Channels and
 * messages rely on both. A page just loaded is told what it missed, and reads only that again.
 */
import { makeSession, makeTenant, renderWithProviders } from '@rocketflare/kit-testkit/integration'
import { WebSocketProvider } from '@rocketflare/kit-ui/components/shell/WebSocketProvider'
import { MESSAGING_PRESENCE_ENTITY } from '@rocketflare/shared/presence/index'
import { useQuery } from '@tanstack/react-query'
import { act, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

/**
 * The kit's one socket client stays connected between tests, and between the files a worker runs; a tenant
 * no other test uses opens a new socket.
 */
const OWN_TENANT = '00000000-0000-4000-8000-0000000000b1'
const OTHER_TENANT = '00000000-0000-4000-8000-0000000000b2'

/** The first connection waits for the page to load, which takes over a second on a busy machine. */
const CONNECTING = { timeout: 5000 }

interface FakeSocket {
  sent: string[]
  onopen?: () => void
  onmessage?: (event: { data: string }) => void
  onclose?: (event: { code: number; reason: string }) => void
}

/** How long ago the page began to load, as the socket client reads it. */
function pageAge(ms: number) {
  vi.spyOn(performance, 'now').mockReturnValue(ms)
  vi.spyOn(performance, 'timeOrigin', 'get').mockImplementation(() => Date.now() - ms)
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function fakeSockets() {
  const sockets: FakeSocket[] = []
  vi.stubGlobal(
    'WebSocket',
    class implements FakeSocket {
      readyState = 1
      sent: string[] = []
      onopen?: () => void
      onmessage?: FakeSocket['onmessage']
      onclose?: FakeSocket['onclose']
      constructor() {
        sockets.push(this)
      }
      send(data: string) {
        this.sent.push(data)
      }
      close() {}
    }
  )
  return sockets
}

it('refetches only the marked queries each time the live connection opens', async () => {
  const sockets = fakeSockets()
  pageAge(10 * 60_000)
  const marked = vi.fn(async () => 1)
  const plain = vi.fn(async () => 1)
  function Page() {
    useQuery({ queryKey: ['marked'], queryFn: marked, meta: { refetchOnSocketOpen: true } })
    useQuery({ queryKey: ['plain'], queryFn: plain })
    return null
  }
  const view = renderWithProviders(
    <WebSocketProvider>
      <Page />
    </WebSocketProvider>,
    { session: { ...makeSession(), tenant: makeTenant({ id: OWN_TENANT }) } }
  )
  await waitFor(() => expect(sockets).toHaveLength(1), CONNECTING)
  await waitFor(() => expect(plain).toHaveBeenCalledTimes(1))
  act(() => sockets[0]?.onopen?.())
  await waitFor(() => expect(marked).toHaveBeenCalledTimes(2))
  // 1012: the Worker was replaced. Each tab comes back at its own moment, within five seconds.
  vi.spyOn(Math, 'random').mockReturnValue(0)
  act(() => sockets[0]?.onclose?.({ code: 1012, reason: '' }))
  await waitFor(() => expect(sockets).toHaveLength(2))
  act(() => sockets[1]?.onopen?.())
  await waitFor(() => expect(marked).toHaveBeenCalledTimes(3))
  expect(plain).toHaveBeenCalledTimes(1)
  view.unmount()
})

it('finishes a refetch while events keep coming, then runs one more', async () => {
  const sockets = fakeSockets()
  const answers: ((value: string) => void)[] = []
  const fetchRows = vi.fn(() => new Promise<string>(resolve => answers.push(resolve)))
  function Page() {
    return <p>{useQuery({ queryKey: ['members'], queryFn: fetchRows }).data ?? 'nothing yet'}</p>
  }
  const view = renderWithProviders(
    <WebSocketProvider>
      <Page />
    </WebSocketProvider>,
    { session: { ...makeSession(), tenant: makeTenant({ id: OTHER_TENANT }) } }
  )
  await waitFor(() => expect(sockets).toHaveLength(1), CONNECTING)
  act(() => sockets[0]?.onopen?.())
  await waitFor(() => expect(fetchRows).toHaveBeenCalledTimes(1))
  await act(async () => answers[0]?.('first'))
  await view.findByText('first')

  const data = JSON.stringify({
    type: 'entity.changed',
    tenantId: OTHER_TENANT,
    at: new Date().toISOString(),
    payload: { entity: 'members' },
  })
  act(() => {
    for (let i = 0; i < 20; i++) sockets[0]?.onmessage?.({ data })
  })
  expect(fetchRows).toHaveBeenCalledTimes(2)
  await act(async () => answers[1]?.('during the burst'))
  expect(await view.findByText('during the burst')).toBeInTheDocument()
  await waitFor(() => expect(fetchRows).toHaveBeenCalledTimes(3))
  await act(async () => answers[2]?.('after it'))
  expect(await view.findByText('after it')).toBeInTheDocument()
  expect(fetchRows).toHaveBeenCalledTimes(3)
  view.unmount()
})

it.each([
  ['nothing, when it missed nothing', [], { presence: 1, other: 1 }],
  [
    'only presence, when it missed only that',
    [MESSAGING_PRESENCE_ENTITY],
    { presence: 2, other: 1 },
  ],
  [
    'all that is marked, when it missed anything else',
    [MESSAGING_PRESENCE_ENTITY, 'members'],
    { presence: 2, other: 2 },
  ],
  ['all that is marked, when nobody can say', null, { presence: 2, other: 2 }],
  ['all that is marked, when no answer comes', undefined, { presence: 2, other: 2 }],
])('a page just loaded reads again %s', async (_, entities, reads) => {
  const sockets = fakeSockets()
  pageAge(1500)
  const tenantId = crypto.randomUUID()
  const presence = vi.fn(async () => 1)
  const other = vi.fn(async () => 1)
  const meta = { refetchOnSocketOpen: true }
  function Page() {
    useQuery({ queryKey: [MESSAGING_PRESENCE_ENTITY, 'probe'], queryFn: presence, meta })
    useQuery({ queryKey: ['other'], queryFn: other, meta })
    return null
  }
  const view = renderWithProviders(
    <WebSocketProvider>
      <Page />
    </WebSocketProvider>,
    { session: { ...makeSession(), tenant: makeTenant({ id: tenantId }) } }
  )
  await waitFor(() => expect(sockets).toHaveLength(1), CONNECTING)
  await waitFor(() => expect(other).toHaveBeenCalledTimes(1))
  act(() => sockets[0]?.onopen?.())
  expect(JSON.parse(sockets[0]?.sent[0] ?? '{}')).toMatchObject({ type: 'catch_up' })
  expect(other).toHaveBeenCalledTimes(1)
  if (entities !== undefined) {
    const missed = entities?.map(entity => ({
      type: 'entity.changed',
      tenantId,
      at: new Date().toISOString(),
      payload: { entity },
    }))
    const data = JSON.stringify({ type: 'caught_up', missed: missed ?? null })
    act(() => sockets[0]?.onmessage?.({ data }))
  }
  await waitFor(() => expect(presence).toHaveBeenCalledTimes(reads.presence), CONNECTING)
  await waitFor(() => expect(other).toHaveBeenCalledTimes(reads.other))
  // A second answer, or a late one, changes nothing.
  act(() => sockets[0]?.onmessage?.({ data: '{"type":"caught_up","missed":null}' }))
  await new Promise(resolve => setTimeout(resolve, 50))
  expect(presence).toHaveBeenCalledTimes(reads.presence)
  expect(other).toHaveBeenCalledTimes(reads.other)
  view.unmount()
})
