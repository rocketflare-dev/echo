/**
 * The conversation pane against a small fake of the messages routes: live arrival, unread, edit and
 * delete, who gets which controls, and a send that fails.
 */
import {
  errorResponse,
  IDS,
  jsonResponse,
  makeSession,
  makeTenant,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { Message, MessagePage } from '@rocketflare/shared/messages/index'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConversationPane } from '@/messaging/ui/messages/ConversationPane'
import { MAX_MESSAGES, type MessageWindow, mergeMessages } from '@/messaging/ui/messages/window'
import { messageKeys } from '@/messaging/ui/query-keys'

const CHANNEL = '00000000-0000-4000-8000-0000000000c1'
const OTHER = '00000000-0000-4000-8000-0000000000a2'
const BASE = `/api/messaging/channels/${CHANNEL}`
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const message = (seq: number, patch: Partial<Message> = {}): Message => ({
  id: uuid(seq),
  channelId: CHANNEL,
  clientId: uuid(seq + 100_000),
  seq,
  rev: seq,
  author: { id: OTHER, name: 'Sam Other', avatarUrl: null },
  body: `message ${seq}`,
  createdAt: new Date(Date.UTC(2026, 0, 1, 10, seq % 60)),
  editedAt: null,
  deletedAt: null,
  rootId: null,
  thread: null,
  echo: null,
  reactions: [],
  files: [],
  mentions: [],
  ...patch,
})
const mine = (seq: number, patch: Partial<Message> = {}) =>
  message(seq, { author: { id: IDS.user, name: 'Me', avatarUrl: null }, ...patch })

const channel = (patch: Partial<Channel> = {}): Channel => ({
  id: CHANNEL,
  kind: 'public',
  name: 'general',
  createdByUserId: OTHER,
  createdAt: new Date(),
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
  ...patch,
})

const page = (items: Message[], patch: Partial<MessagePage> = {}): MessagePage => ({
  items,
  hasOlder: false,
  hasNewer: false,
  rev: Math.max(0, ...items.map(item => item.rev)),
  ...patch,
})

/** `server.changed` is what the next ask for changes answers with. */
function show({
  items = [] as Message[],
  props = {} as Partial<Channel>,
  role = 'member' as 'member' | 'admin' | 'owner',
  routes = {} as Parameters<typeof stubFetch>[0],
} = {}) {
  const server = { changed: [] as Message[] }
  const fetchMock = stubFetch({
    [`GET ${BASE}/messages`]: () => page(items),
    [`GET ${BASE}/changes`]: () => ({
      items: server.changed,
      rev: Math.max(0, ...[...items, ...server.changed].map(item => item.rev)),
      reset: false,
    }),
    [`POST ${BASE}/read`]: () => new Response(null, { status: 204 }),
    ...routes,
  })
  const base = makeSession()
  const view = renderWithProviders(
    <ConversationPane channel={channel({ lastSeq: items.at(-1)?.seq ?? 0, ...props })} />,
    { session: { ...base, tenant: makeTenant({ role }) } }
  )
  /** What the server's nudge does. */
  const nudge = (...changed: Message[]) => {
    server.changed = changed
    return act(() => view.queryClient.invalidateQueries({ queryKey: messageKeys.changes(CHANNEL) }))
  }
  const calls = (method: string, path: string) =>
    fetchMock.mock.calls.filter(
      ([input, init]) => (init?.method ?? 'GET') === method && String(input).split('?')[0] === path
    )
  return { ...view, fetchMock, nudge, calls }
}

/** Holds each send until `answer` is called for it: `stubFetch` cannot answer late. */
function holdSends(save: (sent: { clientId: string; body: string }) => Message) {
  const answers: (() => void)[] = []
  const bodies: string[] = []
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method !== 'POST' || !String(input).endsWith(`${BASE}/messages`))
      return inner(input, init)
    const sent = sentBody(init)
    bodies.push(sent.body)
    const saved = save(sent)
    return new Promise<Response>(resolve => {
      answers.push(() => resolve(jsonResponse({ ...saved, notInChannel: [] }, 201)))
    })
  })
  return { bodies, answer: (n: number) => act(async () => answers[n]?.()) }
}

import { said, write } from './harness'

const list = () => screen.findByRole('list', { name: 'Messages' })
const box = () => screen.findByRole('combobox', { name: 'Message #general' })
const sentBody = (init: RequestInit | undefined) =>
  JSON.parse(String(init?.body)) as { clientId: string; body: string }

const send = async (text: string) => {
  const field = await box()
  write(field, text)
  fireEvent.keyDown(field, { key: 'Enter' })
}

afterEach(() => vi.unstubAllGlobals())

describe('conversation', () => {
  it('R4 a message sent elsewhere appears from the nudge, asking only for what changed', async () => {
    const { nudge, calls } = show({ items: [message(1)] })
    await list()
    await nudge(message(2, { body: 'hello from the other window' }))
    expect(await within(await list()).findByText('hello from the other window')).toBeVisible()
    expect(screen.getByTestId('announcer')).toHaveTextContent(
      'Sam Other: hello from the other window'
    )
    expect(calls('GET', `${BASE}/messages`)).toHaveLength(1)
  })

  it('R4 a sent message shows at once and only once when the nudge beats the response', async () => {
    const { nudge } = show()
    let saved: Message | undefined
    const { answer } = holdSends(sent => {
      saved = mine(1, sent)
      return saved
    })
    await screen.findByText('No messages yet')
    await send('quick one')
    expect(await within(await list()).findByText('quick one')).toBeVisible()
    expect(screen.getByText('(sending)')).toBeInTheDocument()
    await waitFor(() => expect(saved).toBeDefined())
    await nudge(saved as Message)
    await waitFor(() => expect(screen.queryByText('(sending)')).not.toBeInTheDocument())
    expect(within(await list()).getAllByText('quick one')).toHaveLength(1)
    await answer(0)
    expect(within(await list()).getAllByText('quick one')).toHaveLength(1)
  })

  it('R5 a channel the server will not show gives no messages at all', async () => {
    show({ routes: { [`GET ${BASE}/messages`]: () => errorResponse(404, 'Channel not found') } })
    expect(await screen.findByText('The messages did not load.')).toBeVisible()
    expect(screen.queryByRole('list', { name: 'Messages' })).not.toBeInTheDocument()
  })

  it('R6 opening an unread channel shows the New line and marks it read once', async () => {
    const { calls, fetchMock } = show({
      items: [message(1), message(2), message(3)],
      props: { lastReadSeq: 1, unread: true },
    })
    const messages = await list()
    expect(within(messages).getByText('New')).toBeVisible()
    await waitFor(() => expect(calls('POST', `${BASE}/read`)).toHaveLength(1))
    expect(sentRead(calls('POST', `${BASE}/read`)[0]?.[1])).toEqual({ seq: 3 })
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).includes('/messages?around=2'))
    ).toBe(true)
  })

  it('R6 opening a channel clears a backlog longer than what is on screen', async () => {
    const { calls } = show({
      items: [message(1), message(2)],
      props: { lastReadSeq: 1, lastSeq: 400, unread: true },
    })
    await list()
    await waitFor(() => expect(calls('POST', `${BASE}/read`)).toHaveLength(1))
    expect(sentRead(calls('POST', `${BASE}/read`)[0]?.[1])).toEqual({ seq: 400 })
  })

  it('in a busy channel, tells the server of the first message at once and of the rest together', async () => {
    const { calls, nudge } = show({ items: [message(1)], props: { lastReadSeq: 1 } })
    await list()
    const read = () => calls('POST', `${BASE}/read`).map(call => sentRead(call[1]))
    const arrived: Message[] = []
    const arrives = async (seq: number) => {
      arrived.push(message(seq))
      await nudge(...arrived)
      await screen.findByText(`message ${seq}`)
    }
    await arrives(2)
    await waitFor(() => expect(read()).toEqual([{ seq: 2 }]))
    for (const seq of [3, 4, 5]) await arrives(seq)
    await new Promise(resolve => setTimeout(resolve, 600))
    expect(read()).toEqual([{ seq: 2 }])
    await waitFor(() => expect(read()).toEqual([{ seq: 2 }, { seq: 5 }]), { timeout: 3500 })
  })

  it('tells the server before the tab is hidden, whatever is still waiting', async () => {
    const { calls, nudge } = show({ items: [message(1)], props: { lastReadSeq: 1 } })
    await list()
    const read = () => calls('POST', `${BASE}/read`).map(call => sentRead(call[1]))
    await nudge(message(2))
    await waitFor(() => expect(read()).toEqual([{ seq: 2 }]))
    await nudge(message(2), message(3))
    await screen.findByText('message 3')
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange'))
    visible.mockRestore()
    expect(read()).toEqual([{ seq: 2 }, { seq: 3 }])
  })

  // The refetch itself, an edit to the kit's socket provider: tests/ui/socket-catch-up.test.tsx.
  it('R4 the changes are asked for again whenever the live connection opens', async () => {
    const { queryClient } = show({ items: [message(1)] })
    await list()
    const changes = queryClient.getQueryCache().find({ queryKey: messageKeys.changes(CHANNEL) })
    expect(changes?.meta).toEqual({ refetchOnSocketOpen: true })
  })

  it('R4 messages written quickly are sent one at a time, in order', async () => {
    show()
    let seq = 0
    const { bodies, answer } = holdSends(sent => mine(++seq, sent))
    await send('one')
    await send('two')
    await waitFor(() => expect(bodies).toEqual(['one']))
    // Both are on screen at once, whatever the server has answered.
    expect(within(await list()).getByText('two')).toBeVisible()
    expect(bodies).toEqual(['one'])
    await answer(0)
    await waitFor(() => expect(bodies).toEqual(['one', 'two']))
    await answer(1)
    expect(screen.queryByText('Not sent')).not.toBeInTheDocument()
  })

  it('R7 an author edits with ↑ and the edit is marked', async () => {
    const { calls } = show({
      items: [mine(1, { body: 'teh typo' })],
      routes: {
        [`PATCH ${BASE}/messages/${uuid(1)}`]: () => ({
          ...mine(1, { body: 'the typo', rev: 2, editedAt: new Date() }),
          notInChannel: [],
        }),
      },
    })
    await list()
    fireEvent.keyDown(await box(), { key: 'ArrowUp' })
    const editor = await screen.findByRole('combobox', { name: 'Edit your message' })
    write(editor, 'the typo')
    fireEvent.keyDown(editor, { key: 'Enter' })
    expect(await screen.findByText('(edited)')).toBeVisible()
    expect(screen.getByText('the typo')).toBeVisible()
    expect(calls('PATCH', `${BASE}/messages/${uuid(1)}`)).toHaveLength(1)
  })

  it('R7 a deletion leaves no text behind', async () => {
    show({
      items: [mine(1, { body: 'regret this' })],
      routes: {
        [`DELETE ${BASE}/messages/${uuid(1)}`]: () =>
          mine(1, { body: '', rev: 2, deletedAt: new Date() }),
      },
    })
    await list()
    fireEvent.click(screen.getByRole('button', { name: 'Delete message' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete', hidden: true }))
    expect(await screen.findByText('Message deleted')).toBeVisible()
    expect(screen.queryByText('regret this')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete message' })).not.toBeInTheDocument()
  })

  it('R7 editing a message deleted meanwhile shows it as deleted', async () => {
    let gone = false
    show({
      items: [mine(1, { body: 'old words' })],
      routes: {
        [`PATCH ${BASE}/messages/${uuid(1)}`]: () => {
          gone = true
          return errorResponse(409, 'This message was deleted', 'message_deleted')
        },
        [`GET ${BASE}/changes`]: () => ({
          items: gone ? [mine(1, { body: '', rev: 2, deletedAt: new Date() })] : [],
          rev: gone ? 2 : 1,
          reset: false,
        }),
      },
    })
    await list()
    fireEvent.click(screen.getByRole('button', { name: 'Edit message' }))
    const editor = await screen.findByRole('combobox', { name: 'Edit your message' })
    write(editor, 'new words')
    fireEvent.keyDown(editor, { key: 'Enter' })
    expect(await screen.findByText('Message deleted')).toBeVisible()
    expect(screen.queryByRole('combobox', { name: 'Edit your message' })).not.toBeInTheDocument()
  })

  it('R8 someone who has not joined reads, with no message box and nothing marked read', async () => {
    const { calls } = show({ items: [message(1)], props: { isMember: false } })
    expect(await screen.findByText('message 1')).toBeVisible()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    await new Promise(resolve => setTimeout(resolve, 400))
    expect(calls('POST', `${BASE}/read`)).toHaveLength(0)
  })

  it('R9 an admin may delete, never edit, another person’s message in a public channel', async () => {
    show({ items: [message(1)], role: 'admin' })
    await list()
    expect(screen.getByRole('button', { name: 'Delete message' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit message' })).not.toBeInTheDocument()
  })

  it.each([
    ['a member in a public channel', 'member', 'public'],
    ['an admin in a private channel', 'admin', 'private'],
  ] as const)('R9 %s gets no delete on another’s message', async (_who, role, kind) => {
    show({ items: [message(1)], role, props: { kind } })
    await list()
    expect(screen.queryByRole('button', { name: 'Delete message' })).not.toBeInTheDocument()
  })

  it('R11 a failed send stays as Not sent across a reopen, and Retry reuses its clientId', async () => {
    const tries: string[] = []
    const { rerender, calls } = show({
      routes: {
        [`POST ${BASE}/messages`]: (init: RequestInit | undefined) => {
          const { clientId, body } = sentBody(init)
          tries.push(clientId)
          return tries.length === 1
            ? errorResponse(500, 'No')
            : jsonResponse({ ...mine(1, { clientId, body }), notInChannel: [] }, 201)
        },
      },
    })
    await screen.findByText('No messages yet')
    await send('please arrive')
    expect(await screen.findByText('Not sent')).toBeVisible()

    // To another channel and back.
    rerender(<p>elsewhere</p>)
    rerender(<ConversationPane channel={channel()} />)
    expect(await screen.findByText('Not sent')).toBeVisible()
    expect(screen.getByText('please arrive')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByText('Not sent')).not.toBeInTheDocument())
    expect(screen.getAllByText('please arrive')).toHaveLength(1)
    expect(tries).toEqual([tries[0], tries[0]])
    expect(calls('POST', `${BASE}/messages`)).toHaveLength(2)
  })

  it('keeps one draft per channel, and Shift+Enter does not send', async () => {
    const { rerender, calls } = show()
    const field = await box()
    write(field, 'half a thought')
    fireEvent.keyDown(field, { key: 'Enter', shiftKey: true })
    rerender(<p>elsewhere</p>)
    rerender(<ConversationPane channel={channel()} />)
    expect(said(await box())).toBe('half a thought\n')
    expect(calls('POST', `${BASE}/messages`)).toHaveLength(0)
  })

  it('shows a button instead of moving someone who has scrolled up', async () => {
    const { nudge } = show({ items: [message(1), message(2)] })
    await list()
    const scroller = screen.getByTestId('message-scroll')
    Object.defineProperty(scroller, 'scrollHeight', { value: 1000 })
    Object.defineProperty(scroller, 'clientHeight', { value: 100 })
    scroller.scrollTop = 300
    fireEvent.scroll(scroller)
    await nudge(message(3))
    expect(await screen.findByRole('button', { name: 'New messages' })).toBeVisible()
    expect(scroller.scrollTop).toBe(300)
    fireEvent.click(screen.getByRole('button', { name: 'New messages' }))
    expect(scroller.scrollTop).toBe(1000)
  })
})

describe('the loaded window', () => {
  const full = (): MessageWindow => ({
    pages: [page(Array.from({ length: MAX_MESSAGES }, (_, i) => message(i + 1)))],
    pageParams: [{}],
  })
  const next = message(MAX_MESSAGES + 1)

  it('drops the oldest for a reader at the bottom', () => {
    const [held] = mergeMessages(full(), [next], { atBottom: true }).pages
    expect(held?.items).toHaveLength(MAX_MESSAGES)
    expect(held?.items[0]?.seq).toBe(2)
    expect(held?.hasOlder).toBe(true)
  })

  it('stops growing, and drops nothing, for a reader further up', () => {
    const [held] = mergeMessages(full(), [next], { atBottom: false }).pages
    expect(held?.items.map(item => item.seq)[0]).toBe(1)
    expect(held?.items).toHaveLength(MAX_MESSAGES)
    expect(held?.hasNewer).toBe(true)
  })

  it('keeps unchanged messages as they were, and ignores history it does not hold', () => {
    const data: MessageWindow = {
      pages: [page([message(10), message(11)], { hasOlder: true })],
      pageParams: [{}],
    }
    const result = mergeMessages(data, [message(2, { rev: 99 })], { atBottom: true })
    expect(result).toBe(data)
    const edited = mergeMessages(data, [message(11, { rev: 99, body: 'x' })], { atBottom: true })
    expect(edited.pages[0]?.items[0]).toBe(data.pages[0]?.items[0])
  })
})

function sentRead(init: RequestInit | undefined) {
  return JSON.parse(String(init?.body)) as { seq: number }
}
