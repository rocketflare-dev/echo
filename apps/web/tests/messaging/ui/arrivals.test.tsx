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
import { WebSocketProvider } from '@rocketflare/kit-ui/components/shell/WebSocketProvider'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { InfiniteData } from '@tanstack/react-query'
import { act, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ChannelList } from '@/messaging/ui/channels/ChannelList'
import { channelKeys, messageKeys } from '@/messaging/ui/query-keys'
import { CHANNEL, channel, message, messages, type page, SAM, show, uuid } from './harness'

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
