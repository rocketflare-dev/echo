import { errorResponse, jsonResponse } from '@rocketflare/kit-testkit/integration'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  API,
  BASE,
  body,
  CHANNEL,
  message,
  messages,
  mine,
  page,
  paginated,
  place,
  reply,
  rootWith,
  show,
  thread,
  uuid,
} from './harness'

const ROOT = uuid(1)
const THREAD = `${BASE}/messages/${ROOT}/thread`
const open = `/channels/${CHANNEL}?thread=${ROOT}`

beforeEach(() => vi.spyOn(document, 'hasFocus').mockReturnValue(true))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const replyBox = async () =>
  within(await thread()).findByRole('combobox', { name: 'Reply in thread' })
const write = async (field: HTMLElement, text: string) => {
  fireEvent.change(field, { target: { value: text } })
  fireEvent.keyDown(field, { key: 'Enter' })
}

describe('threads', () => {
  it('R1 the original shows its replies and opens them in a side panel; Esc closes it', async () => {
    const { user } = show({ items: [rootWith(2)], replies: [reply(1), reply(2)] })
    await user.click(await screen.findByRole('button', { name: /2 replies/ }))
    const panel = await thread()
    expect(await within(panel).findByText('reply 2')).toBeVisible()
    expect(within(panel).getByText('the original')).toBeVisible()
    expect(screen.getByTestId('location')).toHaveTextContent(`thread=${ROOT}`)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('complementary')).not.toBeInTheDocument())
    expect(screen.getByTestId('location')).not.toHaveTextContent('thread')
  })

  it('R1 “Reply in thread” opens the panel, with a way back', async () => {
    const { user } = show({ items: [rootWith(0)] })
    await user.click(await screen.findByRole('button', { name: 'Reply in thread' }))
    const panel = await thread()
    expect(await replyBox()).toBeVisible()
    await user.click(within(panel).getByRole('button', { name: 'Back to the conversation' }))
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  })

  it('R1 a sent reply goes to the thread and never into the channel list', async () => {
    const root = rootWith(0)
    const { sent } = show({
      route: open,
      items: [root],
      routes: {
        [`POST ${BASE}/messages`]: (init: RequestInit | undefined) => {
          const { clientId, body: text, rootId } = body(init)
          return jsonResponse(
            {
              ...reply(1, { clientId, body: text, rootId }),
              author: mine(1).author,
              notInChannel: [],
            },
            201
          )
        },
      },
    })
    await write(await replyBox(), 'an answer')
    const replies = within(await thread()).getByRole('list', { name: 'Replies' })
    expect(await within(replies).findByText('an answer')).toBeVisible()
    await waitFor(() => expect(within(replies).queryByText('(sending)')).not.toBeInTheDocument())
    expect(within(await messages()).queryByText('an answer')).not.toBeInTheDocument()
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).rootId).toBe(ROOT)
  })

  it('R1 a reply arriving live joins the open thread and raises the count, not the list', async () => {
    const { nudge } = show({ route: open, items: [rootWith(1)], replies: [reply(1)] })
    await within(await thread()).findByText('reply 1')
    await nudge({ ...rootWith(2), rev: 20 }, reply(2, { rev: 20 }))
    expect(await within(await thread()).findByText('reply 2')).toBeVisible()
    expect(await screen.findByRole('button', { name: /2 replies/ })).toBeVisible()
    expect(within(await messages()).queryByText('reply 2')).not.toBeInTheDocument()
  })

  it('R13 a thread with new replies is marked, and opening it marks it read', async () => {
    const { user, sent } = show({
      items: [rootWith(2, {}, true)],
      replies: [reply(1), reply(2)],
    })
    const summary = await screen.findByRole('button', { name: /2 replies.*New/ })
    await user.click(summary)
    await waitFor(() => expect(sent('POST', `${THREAD}/read`)).toHaveLength(1))
    expect(body(sent('POST', `${THREAD}/read`)[0]?.[1])).toEqual({ seq: 2 })
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /2 replies/ })).not.toHaveTextContent('New')
    )
    // A reply alone marks nothing in the channel.
    expect(sent('POST', `${BASE}/read`)).toHaveLength(0)
  })

  it('R13 a new reply while the thread is open is read; in an unfocused window it is not', async () => {
    const { nudge, sent } = show({ route: open, items: [rootWith(1)], replies: [reply(1)] })
    await waitFor(() => expect(sent('POST', `${THREAD}/read`)).toHaveLength(1))
    await nudge(reply(2, { rev: 20 }))
    await waitFor(() => expect(sent('POST', `${THREAD}/read`)).toHaveLength(2))
    vi.mocked(document.hasFocus).mockReturnValue(false)
    await nudge(reply(3, { rev: 30 }))
    await within(await thread()).findByText('reply 3')
    await new Promise(resolve => setTimeout(resolve, 400))
    expect(sent('POST', `${THREAD}/read`)).toHaveLength(2)
  })

  it('R13 the Threads page lists where, who and the text, and links into the thread', async () => {
    show({
      route: '/threads',
      routes: {
        [`GET ${API}/threads`]: paginated([{ channel: place, root: rootWith(3, {}, true) }]),
      },
    })
    const link = await screen.findByRole('link', { name: /general.*Sam Other.*New.*the original/ })
    expect(link).toHaveAttribute('href', `/channels/${CHANNEL}?thread=${ROOT}`)
    expect(link).toHaveTextContent('3 replies')
  })

  it('R13 an empty Threads page says what will appear', async () => {
    show({ route: '/threads', routes: { [`GET ${API}/threads`]: paginated([]) } })
    expect(await screen.findByText(/Threads you write in, or are mentioned in/)).toBeVisible()
  })

  it('R14 a deleted original keeps its place, its count and its open thread', async () => {
    const { nudge } = show({ route: open, items: [rootWith(1)], replies: [reply(1)] })
    await within(await thread()).findByText('reply 1')
    await nudge({ ...rootWith(1), body: '', deletedAt: new Date(), rev: 40 })
    await waitFor(() => expect(screen.getAllByText('Message deleted')).toHaveLength(2))
    expect(within(await thread()).getByText('reply 1')).toBeVisible()
    expect(screen.getByRole('button', { name: /1 reply/ })).toBeVisible()
    expect(await replyBox()).toBeVisible()
  })

  it('a failed reply keeps its text, per thread, and retries with the same clientId', async () => {
    const tries: string[] = []
    const { user } = show({
      route: open,
      items: [rootWith(0)],
      routes: {
        [`POST ${BASE}/messages`]: (init: RequestInit | undefined) => {
          const { clientId, body: text } = body(init)
          tries.push(clientId)
          return tries.length === 1
            ? errorResponse(500, 'No')
            : jsonResponse({ ...reply(1, { clientId, body: text }), notInChannel: [] }, 201)
        },
      },
    })
    await write(await replyBox(), 'please arrive')
    expect(await within(await thread()).findByText('Not sent')).toBeVisible()
    fireEvent.change(await replyBox(), { target: { value: 'half a thought' } })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await user.click(await screen.findByRole('button', { name: 'Reply in thread' }))
    expect(await replyBox()).toHaveValue('half a thought')
    expect(within(await thread()).getByText('please arrive')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByText('Not sent')).not.toBeInTheDocument())
    expect(tries).toEqual([tries[0], tries[0]])
  })

  it('reset reloads the channel and the open thread', async () => {
    let fresh = false
    const { queryClient } = show({
      route: open,
      items: [rootWith(1)],
      routes: {
        [`GET ${THREAD}`]: () => ({
          ...page([reply(1, fresh ? { body: 'reloaded', rev: 99 } : {})]),
          root: rootWith(1),
        }),
        [`GET ${BASE}/changes`]: () => ({ items: [], rev: 99, reset: fresh }),
      },
    })
    await within(await thread()).findByText('reply 1')
    fresh = true
    const { messageKeys } = await import('@/messaging/ui/query-keys')
    await queryClient.invalidateQueries({ queryKey: messageKeys.changes(CHANNEL) })
    expect(await within(await thread()).findByText('reloaded')).toBeVisible()
  })

  it('a link to a reply opens its thread around it and marks it', async () => {
    const { sent } = show({
      route: `${open}&message=2`,
      items: [rootWith(3), message(2, { body: 'in the channel' })],
      replies: [reply(1), reply(2), reply(3)],
    })
    const row = (await within(await thread()).findByText('reply 2')).closest('li')
    expect(row).toHaveAttribute('data-target')
    expect(String(sent('GET', THREAD)[0]?.[0])).toContain('around=2')
    expect(screen.getByText('in the channel').closest('li')).not.toHaveAttribute('data-target')
  })
})
