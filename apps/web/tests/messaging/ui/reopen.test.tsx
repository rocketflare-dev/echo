/**
 * Coming back to a conversation: what was read before is shown at once and only the changes are
 * asked for. A private channel waits for the server to say it is still open to this person.
 */
import { jsonResponse, notFoundResponse } from '@rocketflare/kit-testkit/integration'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { act, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { opensAt } from '@/messaging/ui/messages/window'
import { channelKeys, messageKeys } from '@/messaging/ui/query-keys'
import { API, BASE, CHANNEL, channel, message, page, show, uuid } from './harness'

afterEach(() => vi.unstubAllGlobals())

const OTHER = uuid(900_002)
const OTHER_BASE = `${API}/channels/${OTHER}`
const other = channel({ id: OTHER, name: 'random', lastSeq: 0, lastReadSeq: 0 })

/** Two channels in the list. `gate` holds back or changes the answer about the first. */
function twoChannels(props: Partial<Channel> = {}, items: Message[] = [message(1)]) {
  const state = {
    listed: channel(props),
    detail: () => jsonResponse(channel(props)) as Response,
    hold: null as Promise<void> | null,
  }
  const view = show({
    items,
    props,
    routes: {
      [`GET ${API}/channels`]: () => ({ items: [state.listed, other] }),
      [`GET ${BASE}`]: () => state.detail(),
      [`GET ${OTHER_BASE}`]: other,
      [`GET ${OTHER_BASE}/messages`]: page([]),
      [`GET ${OTHER_BASE}/changes`]: { items: [], rev: 0, reset: false },
      [`POST ${OTHER_BASE}/read`]: () => new Response(null, { status: 204 }),
    },
  })
  // The test client forgets at once; the app's keeps for minutes.
  view.queryClient.setDefaultOptions({ queries: { retry: false, gcTime: 60_000 } })
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://x').pathname
    if (path === BASE && state.hold) await state.hold
    return inner(input, init)
  })
  const go = (name: RegExp) => view.user.click(screen.getByRole('link', { name }))
  return { ...view, state, go }
}

const hold = (state: { hold: Promise<void> | null }) => {
  let release = () => {}
  state.hold = new Promise(resolve => {
    release = resolve
  })
  return () => act(async () => release())
}

const leave = async (go: (name: RegExp) => Promise<void>) => {
  await go(/random/)
  await screen.findByText('No messages yet')
}

it('shows a public channel at once on return, and asks only for what changed', async () => {
  const { state, go, sent } = twoChannels()
  await screen.findByText('message 1')
  await leave(go)
  const release = hold(state)
  const changes = sent('GET', `${BASE}/changes`).length
  await go(/general/)
  // Before the server has answered about the channel.
  expect(screen.getByText('message 1')).toBeVisible()
  await waitFor(() => expect(sent('GET', `${BASE}/changes`).length).toBeGreaterThan(changes))
  expect(sent('GET', `${BASE}/messages`)).toHaveLength(1)
  await release()
})

it('asks for a first visit’s messages without waiting for the answer about the channel', async () => {
  const { state, go, sent, queryClient } = twoChannels()
  await screen.findByText('message 1')
  await leave(go)
  queryClient.removeQueries({ queryKey: messageKeys.pages(CHANNEL) })
  queryClient.removeQueries({ queryKey: channelKeys.detail(CHANNEL) })
  const release = hold(state)
  await go(/general/)
  expect(await screen.findByText('message 1')).toBeVisible()
  expect(sent('GET', `${BASE}/messages`)).toHaveLength(2)
  await release()
})

it('keeps a private channel hidden until the server answers, then loads nothing again', async () => {
  const { state, go, sent } = twoChannels({ kind: 'private' })
  await screen.findByText('message 1')
  await leave(go)
  const release = hold(state)
  await go(/general/)
  expect(screen.queryByText('message 1')).not.toBeInTheDocument()
  await release()
  expect(await screen.findByText('message 1')).toBeVisible()
  expect(sent('GET', `${BASE}/messages`)).toHaveLength(1)
})

it('never shows a private channel the person has lost, and forgets its messages', async () => {
  const { state, go, queryClient } = twoChannels({ kind: 'private' })
  await screen.findByText('message 1')
  await leave(go)
  state.detail = () => notFoundResponse()
  await go(/general/)
  expect(await screen.findByText('There is nothing here')).toBeVisible()
  expect(screen.queryByText('message 1')).not.toBeInTheDocument()
  await waitFor(() => expect(queryClient.getQueryData(messageKeys.pages(CHANNEL))).toBeUndefined())
})

it('does not show a private channel’s kept messages when the check itself fails', async () => {
  const { state, go } = twoChannels({ kind: 'private' })
  await screen.findByText('message 1')
  await leave(go)
  state.detail = () => jsonResponse({ error: 'Down', statusCode: 500 }, 500)
  await go(/general/)
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible()
  expect(screen.queryByText('message 1')).not.toBeInTheDocument()
})

it('asks for an unread private channel’s messages while it waits, around the first unread', async () => {
  const props = { kind: 'private' as const, unread: true, lastSeq: 2, lastReadSeq: 1 }
  const { state, go, sent, queryClient } = twoChannels(props, [message(1), message(2)])
  await screen.findByText('message 2')
  await leave(go)
  queryClient.removeQueries({ queryKey: messageKeys.pages(CHANNEL) })
  await act(() => queryClient.invalidateQueries({ queryKey: channelKeys.list() }))
  const before = sent('GET', `${BASE}/messages`).length
  const release = hold(state)
  await go(/general/)
  await waitFor(() => expect(sent('GET', `${BASE}/messages`)).toHaveLength(before + 1))
  expect(String(sent('GET', `${BASE}/messages`).at(-1)?.[0])).toContain('around=2')
  expect(screen.queryByText('message 2')).not.toBeInTheDocument()
  await release()
  expect(await screen.findByText('New')).toBeVisible()
  expect(sent('GET', `${BASE}/messages`)).toHaveLength(before + 1)
})

it('loads afresh around the New line when what is kept stops short of it', async () => {
  const { state, go, sent, queryClient } = twoChannels()
  await screen.findByText('message 1')
  await leave(go)
  state.listed = channel({ unread: true, lastSeq: 9, lastReadSeq: 1 })
  await act(() => queryClient.invalidateQueries({ queryKey: channelKeys.list() }))
  await go(/general/)
  await waitFor(() => expect(sent('GET', `${BASE}/messages`)).toHaveLength(2))
  expect(String(sent('GET', `${BASE}/messages`)[1]?.[0])).toContain('around=2')
})

it('marks a channel read in the list without reading the lists again', async () => {
  const { sent, queryClient } = twoChannels({ unread: true, lastSeq: 2, lastReadSeq: 1 }, [
    message(1),
    message(2),
  ])
  await screen.findByText('message 2')
  await waitFor(() => expect(sent('POST', `${BASE}/read`)).toHaveLength(1))
  await waitFor(() =>
    expect(
      queryClient.getQueryData<{ items: Channel[] }>(channelKeys.list())?.items[0]
    ).toMatchObject({ unread: false, lastReadSeq: 2 })
  )
  expect(sent('GET', `${API}/channels`)).toHaveLength(1)
})

it('opens kept pages only where they reach', () => {
  const kept = (hasNewer: boolean) => ({
    pages: [{ ...page([message(5), message(9)]), hasNewer }],
    pageParams: [{}],
  })
  expect(opensAt(kept(false), {})).toBe(true)
  expect(opensAt(kept(true), {})).toBe(false)
  expect(opensAt(kept(true), { around: 7 })).toBe(true)
  expect(opensAt(kept(false), { around: 4 })).toBe(false)
  expect(opensAt(kept(false), { around: 10 })).toBe(false)
})
