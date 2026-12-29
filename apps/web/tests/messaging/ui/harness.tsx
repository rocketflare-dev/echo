/** The channels page and the panel's list over a small fake of the messaging routes, for threads, reactions and mentions. */
import {
  IDS,
  makeSession,
  makeTenant,
  paged,
  type RouteTable,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { Message, MessagePage } from '@rocketflare/shared/messages/index'
import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Editor } from '@tiptap/core'
import { Route, Routes, useLocation, useNavigate } from 'react-router'
import { ChannelList } from '@/messaging/ui/channels/ChannelList'
import ChannelsPage from '@/messaging/ui/channels/ChannelsPage'
import OpenEcho from '@/messaging/ui/echo/OpenEcho'
import MentionsPage from '@/messaging/ui/mentions/MentionsPage'
import { PresenceKeeper } from '@/messaging/ui/presence/PresenceKeeper'
import { messageKeys } from '@/messaging/ui/query-keys'

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const CHANNEL = uuid(900_001)
export const API = '/api/messaging'
export const BASE = `${API}/channels/${CHANNEL}`
export const SAM = {
  id: uuid(900_010),
  name: 'Sam Other',
  email: 's@example.test',
  avatarUrl: null,
}

export const message = (seq: number, patch: Partial<Message> = {}): Message => ({
  id: uuid(seq),
  channelId: CHANNEL,
  clientId: uuid(seq + 100_000),
  seq,
  rev: seq,
  author: { id: SAM.id, name: SAM.name, avatarUrl: null },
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
export const mine = (seq: number, patch: Partial<Message> = {}) =>
  message(seq, { author: { id: IDS.user, name: 'Me', avatarUrl: null }, ...patch })

/** An original with replies, and its `n`th reply. */
export const rootWith = (replies: number, patch: Partial<Message> = {}, unread = false) =>
  message(1, {
    body: 'the original',
    thread: replies
      ? {
          replyCount: replies,
          lastSeq: replies,
          lastReplyAt: new Date(Date.UTC(2026, 0, 2)),
          repliers: [{ id: SAM.id, name: SAM.name, avatarUrl: null }],
          unread,
        }
      : null,
    ...patch,
  })
export const reply = (n: number, patch: Partial<Message> = {}) =>
  message(n, { id: uuid(500 + n), rootId: uuid(1), body: `reply ${n}`, rev: 10 + n, ...patch })

export const channel = (patch: Partial<Channel> = {}): Channel => ({
  id: CHANNEL,
  kind: 'public',
  name: 'general',
  createdByUserId: SAM.id,
  createdAt: new Date(),
  isMember: true,
  canRemoveMembers: false,
  lastSeq: 1,
  lastReadSeq: 1,
  unread: false,
  unreadMentions: 0,
  canMentionChannel: true,
  notify: 'mentions',
  withEcho: false,
  people: [],
  ...patch,
})

export const page = (items: Message[]): MessagePage => ({
  items,
  hasOlder: false,
  hasNewer: false,
  rev: Math.max(0, ...items.map(item => item.rev)),
})

export const place = { id: CHANNEL, kind: 'public' as const, name: 'general', people: [] }

export const body = (init: RequestInit | undefined) =>
  JSON.parse(String(init?.body)) as Record<string, string> & { body: string; clientId: string }

function Location() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <output data-testid="location">{pathname + search}</output>
      <button type="button" data-testid="browser-back" onClick={() => navigate(-1)} />
    </>
  )
}

export function show({
  route = `/channels/${CHANNEL}`,
  items = [] as Message[],
  replies = [] as Message[],
  props = {} as Partial<Channel>,
  people = [] as (typeof SAM)[],
  members = [] as (typeof SAM)[],
  routes = {} as RouteTable,
  session = {} as Parameters<typeof makeSession>[0],
  role = 'member' as 'owner' | 'member' | 'guest',
} = {}) {
  const server = { changed: [] as Message[] }
  const root = items[0]
  const calls: RouteTable = {
    [`GET ${API}/channels`]: { items: [channel(props)] },
    [`GET ${BASE}`]: channel(props),
    [`GET ${BASE}/messages`]: page(items),
    [`GET ${BASE}/changes`]: () => ({
      items: server.changed,
      rev: Math.max(0, ...[...items, ...replies, ...server.changed].map(item => item.rev)),
      reset: false,
    }),
    [`POST ${BASE}/read`]: () => new Response(null, { status: 204 }),
    [`GET ${BASE}/members`]: { items: members.map(p => ({ ...p, isCreator: false })) },
    [`GET ${BASE}/decisions/marks`]: { items: [] },
    [`GET ${API}/people`]: { items: people },
    [`GET ${API}/blocks`]: { items: [] },
    [`GET ${API}/emoji`]: { items: [], canAdd: true },
    [`GET ${API}/presence`]: { mine: { hidden: false, status: null }, items: [] },
    [`POST ${API}/presence/active`]: () => new Response(null, { status: 204 }),
    ...(root && {
      [`GET ${BASE}/messages/${root.id}/thread`]: { ...page(replies), root },
      [`POST ${BASE}/messages/${root.id}/thread/read`]: () => new Response(null, { status: 204 }),
    }),
    ...routes,
  }
  const fetchMock = stubFetch(calls)
  const tenant = makeTenant({ role })
  const base = makeSession({ tenant, ...session })
  const view = renderWithProviders(
    <>
      <PresenceKeeper />
      <ChannelList />
      <Routes>
        <Route path="/ask-echo" element={<OpenEcho />} />
        <Route path="/channels" element={<ChannelsPage />} />
        <Route path="/channels/:channelId" element={<ChannelsPage />} />
        <Route path="/channels/:channelId/settings" element={<ChannelsPage />} />
        <Route path="/mentions" element={<MentionsPage />} />
      </Routes>
      <Location />
    </>,
    { route, session: { ...base, tenant } }
  )
  const nudge = (...changed: Message[]) => {
    server.changed = changed
    return act(() => view.queryClient.invalidateQueries({ queryKey: messageKeys.changes(CHANNEL) }))
  }
  const sent = (method: string, path: string) =>
    fetchMock.mock.calls.filter(
      ([input, init]) =>
        (init?.method ?? 'GET') === method && new URL(String(input), 'http://x').pathname === path
    )
  return { ...view, fetchMock, nudge, sent, user: userEvent.setup() }
}

export const messages = () => screen.findByRole('list', { name: 'Messages' })
export const thread = () => screen.findByRole('complementary', { name: 'Thread' })
export const paginated = <T,>(items: T[], extra: object = {}) => ({ ...paged(items), ...extra })

// jsdom lays nothing out; the message box asks where its caret is to keep it in view.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
document.elementFromPoint = () => null

export const editorOf = (field: HTMLElement) => (field as HTMLElement & { editor: Editor }).editor

/** What the message box says, a line each. */
export const said = (field: HTMLElement) => editorOf(field).getText({ blockSeparator: '\n' })

/** Types in the message box at the caret, letter by letter, as the browser tells it. */
export function typeIn(field: HTMLElement, text: string) {
  act(() => {
    const { view } = editorOf(field)
    view.focus()
    for (const letter of text) {
      const { from, to } = view.state.selection
      const plain = () => view.state.tr.insertText(letter, from, to)
      if (!view.someProp('handleTextInput', handle => handle(view, from, to, letter, plain)))
        view.dispatch(plain())
    }
  })
}

/** Leaves `text` in the message box: typed on where it starts with what is there, else in its place. */
export function write(field: HTMLElement, text: string) {
  const editor = editorOf(field)
  const now = said(field)
  act(() => {
    if (text.startsWith(now)) editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    else editor.commands.clearContent(true)
  })
  typeIn(field, text.startsWith(now) ? text.slice(now.length) : text)
}

/** Puts the caret `at` letters into the first line. */
export const caretAt = (field: HTMLElement, at: number) =>
  act(() => void editorOf(field).commands.setTextSelection(at + 1))

export const pressEnter = (field: HTMLElement) => fireEvent.keyDown(field, { key: 'Enter' })
