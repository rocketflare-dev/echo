/** Channels and direct messages: the list, the open channel and the ways in and out of one. */
import {
  errorResponse,
  IDS,
  makeSession,
  notFoundResponse,
  paged,
  type RouteTable,
  renderWithProviders,
  requestBody,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { Channel } from '@rocketflare/shared/channels/index'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChannelList } from '@/messaging/ui/channels/ChannelList'
import ChannelsPage from '@/messaging/ui/channels/ChannelsPage'
import { channelKeys, messageKeys } from '@/messaging/ui/query-keys'

vi.mock('@/messaging/ui/messages/ConversationPane', () => ({
  ConversationPane: ({ channel }: { channel: { id: string } }) => (
    <div data-testid="pane">{channel.id}</div>
  ),
}))

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ADA = { id: id(91), name: 'Ada Byron', email: 'ada@example.com', avatarUrl: null }
const BEN = { id: id(92), name: null, email: 'ben@example.com', avatarUrl: null }
const API = '/api/messaging'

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

function show(route: string, routes: RouteTable = {}, mine: Channel[] = []) {
  const fetch = stubFetch({
    [`${API}/channels`]: { items: mine },
    [`${API}/people`]: { items: [ADA, BEN] },
    ...routes,
  })
  const view = renderWithProviders(
    <>
      <ChannelList />
      <Routes>
        <Route path="/channels" element={<ChannelsPage />} />
        <Route path="/channels/:channelId" element={<ChannelsPage />} />
      </Routes>
    </>,
    { route, session: makeSession() }
  )
  return { fetch, user: userEvent.setup(), ...view }
}

const list = () => screen.findByRole('group', { name: 'Your conversations' })

afterEach(() => vi.unstubAllGlobals())

describe('the list of conversations', () => {
  it('keeps channels and direct messages apart, marks unread in words and locks a private one', async () => {
    show(`/channels/${id(1)}`, { [`${API}/channels/${id(1)}`]: channel(1) }, [
      channel(1),
      channel(2, { kind: 'private', name: 'secret', unread: true }),
      channel(3, { kind: 'dm', name: null, people: [ADA, BEN] }),
    ])
    const nav = await list()
    const channels = await within(nav).findByRole('region', { name: 'Channels' })
    const secret = within(channels).getByRole('link', { name: /secret.*unread/ })
    expect(within(secret).getByRole('img', { name: 'Private channel' })).toBeInTheDocument()
    expect(within(channels).getByRole('link', { name: /channel-1/ })).toHaveAttribute(
      'aria-current',
      'page'
    )
    const directs = within(nav).getByRole('region', { name: 'Direct messages' })
    expect(
      within(directs).getByRole('link', { name: /Ada Byron, ben@example.com/ })
    ).toBeInTheDocument()
    expect(nav).not.toHaveTextContent(/created/i)
  })

  it('says what to do with nothing open', async () => {
    show('/channels')
    expect(await screen.findByText('Pick a conversation')).toBeInTheDocument()
  })
})

describe('the channel header', () => {
  const mine = channel(2, { kind: 'private', name: 'plans' })
  const open = (isCreator: boolean) =>
    show(`/channels/${mine.id}`, {
      [`${API}/channels/${mine.id}`]: mine,
      [`${API}/channels/${mine.id}/members`]: { items: [{ ...ADA, isCreator }] },
    })

  it('R13: the header says who created the channel and when, and the list does not', async () => {
    open(true)
    expect(await screen.findByText(/^Created by Ada Byron, .*Mar/)).toBeVisible()
    const list = screen.getByRole('group', { name: 'Your conversations' })
    expect(list).not.toHaveTextContent(/Created by|Ada/)
  })

  it('says only when, once the creator is no longer in it', async () => {
    open(false)
    expect(await screen.findByText(/^Created .*Mar/)).not.toHaveTextContent(/ by |Ada/)
  })
})

describe('channels', () => {
  it('R1: a member creates a public channel and is taken to it', async () => {
    const made = channel(5, { name: 'team-news' })
    const { fetch, user } = show('/channels?view=new', {
      [`POST ${API}/channels`]: made,
      [`${API}/channels/${made.id}`]: made,
    })
    await user.type(await screen.findByRole('textbox', { name: 'Name' }), 'Team News{Enter}')
    expect(await screen.findByTestId('pane')).toHaveTextContent(made.id)
    expect(requestBody(fetch, `POST ${API}/channels`)).toEqual({
      kind: 'public',
      name: 'team-news',
      userIds: [],
    })
  })

  it('R1: a public channel found by browsing can be joined', async () => {
    const found = channel(6, { name: 'open' })
    const { fetch, user } = show('/channels?view=browse', {
      [`${API}/channels/browse`]: paged([
        { id: found.id, name: 'open', memberCount: 1, isMember: false },
      ]),
      [`POST ${API}/channels/${found.id}/join`]: found,
      [`${API}/channels/${found.id}`]: found,
    })
    await user.click(await screen.findByRole('button', { name: 'Join open' }))
    expect(await screen.findByTestId('pane')).toHaveTextContent(found.id)
    expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/join'))).toBe(true)
  })

  it('R1: a taken name is said under the field', async () => {
    const { user } = show('/channels?view=new', {
      [`POST ${API}/channels`]: () => errorResponse(409, 'Taken', 'channel_name_taken'),
    })
    await user.type(await screen.findByRole('textbox', { name: 'Name' }), 'general{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('already has that name')
  })

  it('R2: a member creates a private channel and adds people', async () => {
    const made = channel(7, { kind: 'private', name: 'plans' })
    const { fetch, user } = show('/channels?view=new', {
      [`POST ${API}/channels`]: made,
      [`${API}/channels/${made.id}`]: made,
    })
    await user.type(await screen.findByRole('textbox', { name: 'Name' }), 'plans')
    await user.click(screen.getByRole('radio', { name: 'Private' }))
    await user.click(await screen.findByRole('checkbox', { name: /Ada Byron/ }))
    await user.click(screen.getByRole('button', { name: 'Create channel' }))
    expect(await screen.findByTestId('pane')).toBeInTheDocument()
    expect(requestBody(fetch, `POST ${API}/channels`)).toEqual({
      kind: 'private',
      name: 'plans',
      userIds: [ADA.id],
    })
  })

  it('R2: a link someone may not open says only that there is nothing there', async () => {
    show(`/channels/${id(8)}`)
    expect(await screen.findByText('There is nothing here')).toBeInTheDocument()
    expect(screen.queryByTestId('pane')).not.toBeInTheDocument()
    expect(screen.queryByText(/private|removed|channel-8/i)).not.toBeInTheDocument()
  })

  it('R3: a member starts a direct message with several people, by keyboard', async () => {
    const dm = channel(9, { kind: 'dm', name: null, people: [ADA, BEN] })
    const { fetch, user } = show('/channels?view=dm', {
      [`POST ${API}/direct-messages`]: dm,
      [`${API}/channels/${dm.id}`]: dm,
    })
    ;(await screen.findByRole('checkbox', { name: /Ada Byron/ })).focus()
    await user.keyboard(' ')
    screen.getByRole('checkbox', { name: /ben@example.com/ }).focus()
    await user.keyboard(' ')
    screen.getByRole('button', { name: 'Start conversation' }).focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('heading', { name: 'Ada Byron, ben@example.com' })).toBeVisible()
    expect(requestBody(fetch, `POST ${API}/direct-messages`)).toEqual({
      userIds: [ADA.id, BEN.id],
    })
    expect(screen.queryByRole('button', { name: 'Leave' })).not.toBeInTheDocument()
    expect(screen.queryByText(/^Created/)).not.toBeInTheDocument()
  })

  it('R5: a direct link into another workspace shows no channel, person or message', async () => {
    const { fetch } = show(`/channels/${id(10)}`, {
      [`${API}/channels/${id(10)}`]: notFoundResponse,
    })
    expect(await screen.findByText('There is nothing here')).toBeInTheDocument()
    expect(screen.queryByTestId('pane')).not.toBeInTheDocument()
    expect(fetch.mock.calls.some(([url]) => String(url).includes('/members'))).toBe(false)
  })

  it('R8: a reader who has not joined sees the messages and a Join button, then joins', async () => {
    let joined = false
    const open = () => channel(11, { isMember: joined })
    const { user } = show(`/channels/${id(11)}`, {
      [`${API}/channels/${id(11)}`]: open,
      [`POST ${API}/channels/${id(11)}/join`]: () => {
        joined = true
        return open()
      },
    })
    const join = await screen.findByRole('button', { name: 'Join channel' })
    expect(screen.getByTestId('pane')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Leave' })).not.toBeInTheDocument()
    await user.click(join)
    expect(await screen.findByRole('button', { name: 'Leave' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Join channel' })).not.toBeInTheDocument()
  })

  it('R10: leaving a private channel closes it and drops its messages', async () => {
    const mine = channel(12, { kind: 'private', name: 'quiet' })
    const { user, queryClient, fetch } = show(
      `/channels/${mine.id}`,
      {
        [`${API}/channels/${mine.id}`]: mine,
        [`POST ${API}/channels/${mine.id}/leave`]: undefined,
      },
      [mine]
    )
    // The test client keeps nothing unobserved unless told to.
    queryClient.setQueryDefaults(messageKeys.all, { gcTime: 60_000 })
    queryClient.setQueryData(messageKeys.pages(mine.id), { pages: [] })
    await user.click(await screen.findByRole('button', { name: 'Leave' }))
    await user.click(screen.getByRole('button', { name: 'Leave channel' }))
    expect(await screen.findByText('Pick a conversation')).toBeInTheDocument()
    expect(queryClient.getQueryData(messageKeys.pages(mine.id))).toBeUndefined()
    expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/leave'))).toBe(true)
  })

  it('R10: only someone the server allows is offered Remove, and it removes', async () => {
    const mine = channel(13, { kind: 'private', canRemoveMembers: true })
    const { user, fetch } = show(`/channels/${mine.id}`, {
      [`${API}/channels/${mine.id}`]: mine,
      [`${API}/channels/${mine.id}/members`]: { items: [{ ...ADA, isCreator: false }] },
      [`DELETE ${API}/channels/${mine.id}/members/${ADA.id}`]: undefined,
    })
    await user.click(await screen.findByRole('button', { name: 'Members' }))
    await user.click(await screen.findByRole('button', { name: 'Remove Ada Byron' }))
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() =>
      expect(fetch.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(true)
    )
  })

  it('R10: without that permission there is no Remove', async () => {
    const mine = channel(14, { kind: 'private' })
    const { user } = show(`/channels/${mine.id}`, {
      [`${API}/channels/${mine.id}`]: mine,
      [`${API}/channels/${mine.id}/members`]: { items: [{ ...ADA, isCreator: true }] },
    })
    await user.click(await screen.findByRole('button', { name: 'Members' }))
    await screen.findByRole('list', { name: 'Members' })
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument()
  })

  it('R10: a removed person loses the open channel and its messages on the next nudge', async () => {
    let removed = false
    const mine = channel(15, { kind: 'private', name: 'board' })
    const { queryClient } = show(`/channels/${mine.id}`, {
      [`${API}/channels`]: () => ({ items: removed ? [] : [mine] }),
      [`${API}/channels/${mine.id}`]: () => (removed ? notFoundResponse() : mine),
    })
    queryClient.setQueryDefaults(messageKeys.all, { gcTime: 60_000 })
    await screen.findByTestId('pane')
    queryClient.setQueryData(messageKeys.pages(mine.id), { pages: [] })
    removed = true
    await queryClient.invalidateQueries({ queryKey: channelKeys.all })
    expect(await screen.findByText('There is nothing here')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('board')).not.toBeInTheDocument())
    await waitFor(() =>
      expect(queryClient.getQueryData(messageKeys.pages(mine.id))).toBeUndefined()
    )
  })
})
