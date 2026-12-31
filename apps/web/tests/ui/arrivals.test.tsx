/**
 * A new message moves the reader's list without a request. `tests/messaging/load/client.ts` counts
 * requests by these rules. Pins the edit to kit-ui's `WebSocketProvider` that asks a unit first.
 */
import {
  IDS,
  makeSession,
  makeTenant,
  renderWithProviders,
} from '@rocketflare/kit-testkit/integration'
import {
  type RealtimeHandler,
  WebSocketProvider,
} from '@rocketflare/kit-ui/components/shell/WebSocketProvider'
import type { Channel } from '@rocketflare/shared/channels/index'
import {
  MESSAGING_CHANGED_ENTITY,
  MESSAGING_CHANNELS_ENTITY,
  messagingChangesEntity,
} from '@rocketflare/shared/messaging/index'
import type { InfiniteData, QueryClient } from '@tanstack/react-query'
import { act, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ChannelList } from '@/messaging/ui/channels/ChannelList'
import { messagingUi } from '@/messaging/ui/index'
import type { MessageWindow } from '@/messaging/ui/messages/window'
import { channelKeys, messageKeys } from '@/messaging/ui/query-keys'
import {
  BASE,
  CHANNEL,
  channel,
  message,
  messages,
  type page,
  SAM,
  show,
  uuid,
} from '../messaging/ui/harness'

afterEach(() => vi.unstubAllGlobals())

let workspaces = 0
/** The channel list with a live connection, which `tell` speaks for. The list is all it ever asks for. */
async function live(
  items: Channel[],
  answer: () => Promise<Response> = async () => Response.json({ items })
) {
  let socket: { onopen?: () => void; onmessage?: (event: { data: string }) => void } = {}
  vi.stubGlobal(
    'WebSocket',
    class {
      readyState = 1
      constructor() {
        socket = this as typeof socket
      }
      send() {}
      close() {}
    }
  )
  // The one socket client stays connected between tests; another workspace opens a new socket.
  const tenantId = uuid(700_000 + ++workspaces)
  const fetchMock = vi.fn(answer)
  vi.stubGlobal('fetch', fetchMock)
  const view = renderWithProviders(
    <WebSocketProvider>
      <ChannelList />
    </WebSocketProvider>,
    { session: { ...makeSession(), tenant: makeTenant({ id: tenantId }) } }
  )
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  const tell = (hint: object = {}) =>
    act(async () =>
      socket.onmessage?.({
        data: JSON.stringify({
          type: 'entity.changed',
          tenantId,
          at: new Date().toISOString(),
          payload: { entity: 'messaging:channels', ...hint },
        }),
      })
    )
  return { ...view, fetchMock, tell }
}
const arrived = (seq: number, authorId = SAM.id, channelId = CHANNEL) => ({
  arrived: { channelId, seq, authorId },
})
const row = (name: RegExp) => screen.findByRole('link', { name })

it('marks the channel unread when a message arrives, and asks for nothing', async () => {
  const { tell, fetchMock, unmount } = await live([channel()])
  expect(await row(/general/)).not.toHaveAttribute('data-unread')
  await tell(arrived(2))
  expect(await row(/general, unread/)).toHaveAttribute('data-unread')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  unmount()
})

it('does not call the reader’s own message unread, or an old one new', async () => {
  const { tell, fetchMock, queryClient, unmount } = await live([channel()])
  await row(/general/)
  await tell(arrived(2, IDS.user))
  await tell(arrived(1))
  expect(await row(/general/)).not.toHaveAttribute('data-unread')
  expect(queryClient.getQueryData(channelKeys.list())).toMatchObject({
    items: [{ lastSeq: 2, lastReadSeq: 2, unread: false }],
  })
  expect(fetchMock).toHaveBeenCalledTimes(1)
  unmount()
})

it('keeps a muted channel quiet', async () => {
  const { tell, unmount } = await live([channel({ notify: 'muted' })])
  await row(/general/)
  await tell(arrived(2))
  expect(await row(/general/)).not.toHaveAttribute('data-unread')
  unmount()
})

it('clears the mark once another tab of the reader’s has read it', async () => {
  const { tell, fetchMock, unmount } = await live([channel({ lastSeq: 3, unread: true })])
  expect(await row(/general, unread/)).toHaveAttribute('data-unread')
  await tell({ read: { channelId: CHANNEL, seq: 3 } })
  expect(await row(/general/)).not.toHaveAttribute('data-unread')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  unmount()
})

it.each([
  ['a channel it does not list', arrived(2, SAM.id, uuid(900_777))],
  ['a nudge that gives no number', {}],
  ['a hint it cannot read', { arrived: { channelId: 'nonsense' } }],
])('reads the list again for %s', async (_, hint) => {
  const { tell, fetchMock, unmount } = await live([channel()])
  await row(/general/)
  await tell(hint)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  unmount()
})

it('reads the list again when a message arrives while an older answer is on its way', async () => {
  const answers: ((body: Response) => void)[] = []
  const { tell, fetchMock, unmount } = await live(
    [],
    () => new Promise<Response>(resolve => answers.push(resolve))
  )
  await tell(arrived(2))
  await act(async () => answers[0]?.(Response.json({ items: [channel()] })))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  await act(async () =>
    answers[1]?.(Response.json({ items: [channel({ lastSeq: 2, unread: true })] }))
  )
  expect(await row(/general, unread/)).toHaveAttribute('data-unread')
  unmount()
})

it('draws only the new message when one arrives', async () => {
  const { queryClient, unmount } = show({ items: [message(1), message(2)] })
  await messages()
  let drawn = 0
  const counted = (seq: number) => {
    const one = message(seq)
    return Object.defineProperty({ ...one }, 'files', {
      enumerable: true,
      get: () => {
        drawn++
        return []
      },
    })
  }
  const held = [counted(1), counted(2)]
  const put = (items: ReturnType<typeof message>[], lastSeq: number) =>
    act(async () => {
      queryClient.setQueryData<InfiniteData<ReturnType<typeof page>>>(messageKeys.pages(CHANNEL), {
        pages: [{ items, hasOlder: false, hasNewer: false, rev: lastSeq }],
        pageParams: [{}],
      })
      queryClient.setQueryData(channelKeys.detail(CHANNEL), channel({ lastSeq }))
    })
  await put(held, 2)
  await waitFor(() => expect(drawn).toBeGreaterThan(0))
  drawn = 0
  await put([...held, message(3)], 3)
  expect(await screen.findByText('message 3')).toBeVisible()
  expect(drawn).toBe(0)
  unmount()
})

/** As `WebSocketProvider` offers it: `true` once nothing is left to ask for. */
const offer = (client: QueryClient, payload: object) => {
  const handlers = (messagingUi.extensions?.['realtime.handlers'] ?? []) as RealtimeHandler[]
  let taken = false
  act(() => {
    taken = handlers.some(handle =>
      handle({ type: 'entity.changed', tenantId: IDS.tenant, at: '', payload } as never, {
        queryClient: client,
        userId: IDS.user,
      })
    )
  })
  return taken
}
/** The two nudges of one new message, the way they come over the wire. */
function arrives(client: QueryClient, sent: ReturnType<typeof message>) {
  const { seq, rev } = sent
  offer(client, {
    entity: MESSAGING_CHANNELS_ENTITY,
    arrived: JSON.parse(
      JSON.stringify({ channelId: CHANNEL, seq, authorId: SAM.id, message: sent })
    ),
  })
  return offer(client, { entity: messagingChangesEntity(CHANNEL), rev })
}

const revHeld = (client: QueryClient) =>
  client.getQueryData<MessageWindow>(messageKeys.pages(CHANNEL))?.pages[0]?.rev ?? 0

it('shows a message that came with its nudge, and asks for nothing', async () => {
  const { queryClient, sent, unmount } = show({ items: [message(1), message(2)] })
  await messages()
  await waitFor(() => expect(sent('GET', `${BASE}/changes`)).not.toHaveLength(0))
  await waitFor(() => expect(queryClient.isFetching()).toBe(0))
  const asked = sent('GET', `${BASE}/changes`).length
  const rev = revHeld(queryClient)

  expect(arrives(queryClient, message(3, { rev: rev + 1 }))).toBe(true)
  expect(await screen.findByText('message 3')).toBeVisible()
  // The same one again changes nothing.
  expect(arrives(queryClient, message(3, { rev: rev + 1 }))).toBe(true)
  expect(screen.getAllByText('message 3')).toHaveLength(1)
  expect(sent('GET', `${BASE}/changes`)).toHaveLength(asked)

  // One was missed: this one is not shown out of turn, and the tab is left to ask for both.
  expect(arrives(queryClient, message(5, { rev: rev + 3 }))).toBe(false)
  expect(screen.queryByText('message 5')).toBeNull()
  unmount()
})

it('leaves a message to be asked for while an answer is on its way, or the channel is closed', async () => {
  const { queryClient, unmount } = show({ items: [message(1)] })
  await messages()
  await waitFor(() => expect(queryClient.isFetching()).toBe(0))
  const rev = revHeld(queryClient)
  let answer = (_: number) => {}
  const out = queryClient.fetchQuery({
    queryKey: [...messageKeys.pages(CHANNEL), 'older'],
    queryFn: () => new Promise<number>(resolve => (answer = resolve)),
  })
  expect(arrives(queryClient, message(2, { rev: rev + 1 }))).toBe(false)
  answer(1)
  await out
  unmount()
  expect(arrives(queryClient, message(2, { rev: rev + 1 }))).toBe(false)
})

it('closes a channel the reader was taken out of, and forgets its messages, before any answer', async () => {
  const { queryClient, unmount } = show({ items: [message(1), message(2)] })
  await messages()
  await waitFor(() => expect(queryClient.isFetching()).toBe(0))
  queryClient.setQueryData(channelKeys.list(), { items: [channel()] })
  const removed = { channelId: CHANNEL }
  // Not taken: the lists are read again as well.
  expect(offer(queryClient, { entity: MESSAGING_CHANNELS_ENTITY, removed })).toBe(false)
  await waitFor(() => expect(screen.queryByText('message 2')).toBeNull())
  expect(queryClient.getQueryData(messageKeys.pages(CHANNEL))).toBeUndefined()
  expect(queryClient.getQueryData(channelKeys.detail(CHANNEL))).toBeNull()
  expect(queryClient.getQueryData(channelKeys.list())).toEqual({ items: [] })
  // One still on its way to them is not taken in.
  expect(arrives(queryClient, message(3, { rev: 3 }))).toBe(false)
  expect(screen.queryByText('message 3')).toBeNull()
  unmount()
})

it('takes in an edit and a reaction with no request, and keeps which reactions are the reader’s own', async () => {
  const mine = { emoji: '🎉', count: 1, mine: true, names: ['Me'] }
  const { queryClient, sent, unmount } = show({
    items: [message(1), message(2, { reactions: [mine] })],
  })
  await messages()
  await waitFor(() => expect(sent('GET', `${BASE}/changes`)).not.toHaveLength(0))
  await waitFor(() => expect(queryClient.isFetching()).toBe(0))
  const asked = sent('GET', `${BASE}/changes`).length
  let rev = revHeld(queryClient)
  /** Whether the nudge after it leaves nothing to ask for. */
  const changes = (change: object, at = ++rev) => {
    const hint = { channelId: CHANNEL, messageId: message(2).id, rev: at, change }
    expect(offer(queryClient, { entity: MESSAGING_CHANGED_ENTITY, ...hint })).toBe(true)
    return offer(queryClient, { entity: messagingChangesEntity(CHANNEL), rev: at })
  }
  const held = () =>
    queryClient
      .getQueryData<MessageWindow>(messageKeys.pages(CHANNEL))
      ?.pages[0]?.items.find(one => one.id === message(2).id)
  const { mine: _, ...party } = mine
  const thumb = { emoji: '👍', count: 1, names: ['Sam'] }

  expect(changes({ edit: { body: 'put right', editedAt: new Date(), mentions: [] } })).toBe(true)
  expect(await screen.findByText('put right')).toBeVisible()
  const by = (id: string, emoji: string, on: boolean, all: object[]) => ({
    reacted: { by: id, emoji, on, all },
  })
  expect(changes(by(SAM.id, '👍', true, [party, thumb]))).toBe(true)
  expect(held()?.reactions.map(r => [r.emoji, r.mine])).toEqual([
    ['🎉', true],
    ['👍', false],
  ])
  // The reader's own, from another tab.
  expect(changes(by(IDS.user, '👍', true, [party, { ...thumb, count: 2 }]))).toBe(true)
  expect(held()?.reactions[1]).toMatchObject({ count: 2, mine: true })
  expect(changes(by(IDS.user, '🎉', false, [{ ...thumb, count: 2 }]))).toBe(true)
  expect(held()?.reactions.map(r => r.emoji)).toEqual(['👍'])
  expect(sent('GET', `${BASE}/changes`)).toHaveLength(asked)

  // Out of turn, or of a kind this page does not know: asked for.
  expect(changes({ edit: { body: 'too soon', editedAt: null, mentions: [] } }, rev + 2)).toBe(false)
  expect(changes({ pinned: true })).toBe(false)
  expect(screen.queryByText('too soon')).toBeNull()
  unmount()
})
