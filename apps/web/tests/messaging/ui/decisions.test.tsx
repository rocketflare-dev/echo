/** Decisions: the box under a noticed message, the menu, the dialog and the channel's list. */
import {
  errorResponse,
  IDS,
  jsonResponse,
  type RouteTable,
} from '@rocketflare/kit-testkit/integration'
import type { Channel } from '@rocketflare/shared/channels/index'
import { type Decision, messagingDecisionsEntity } from '@rocketflare/shared/decisions/index'
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  API,
  BASE,
  body,
  CHANNEL,
  message,
  messages,
  mine,
  SAM,
  show,
  thread,
  uuid,
} from './harness'

afterEach(() => vi.unstubAllGlobals())

const SUGGESTED = uuid(700_001)
const EARLIER = uuid(700_002)
const LATER = uuid(700_003)
const URL_ = `${BASE}/decisions`

const decision = (id: string, seq: number, patch: Partial<Decision> = {}): Decision => ({
  id,
  channelId: CHANNEL,
  state: 'recorded',
  message: {
    id: uuid(seq),
    rootId: null,
    seq,
    author: SAM,
    text: `message ${seq}`,
    sentAt: new Date(Date.UTC(2026, 0, 1, 10, seq)),
  },
  words: null,
  recordedBy: { id: IDS.user, name: 'Me', avatarUrl: null, email: 'me@example.test' },
  replaces: null,
  replaced: false,
  lastDay: null,
  over: false,
  ...patch,
})

const old = decision(EARLIER, 20, { words: 'Launch is on 7 January' })
const noticed = decision(SUGGESTED, 2, {
  state: 'suggested',
  recordedBy: null,
  replaces: { id: EARLIER, text: 'Launch is on 7 January' },
})

const listed = (items: Decision[]) => ({
  items,
  pagination: { page: 1, pageSize: 20, total: items.length, totalPages: 1 },
})

/** The decisions routes, over what is recorded and what is noticed. */
function server(recorded: Decision[] = [old], suggested: Decision[] = []) {
  const held = { recorded, suggested }
  const routes: RouteTable = {
    [`GET ${URL_}`]: (_init: RequestInit | undefined, url: URL) => {
      const state = url.searchParams.get('state')
      if (state === 'suggested') return listed(held.suggested)
      const id = url.searchParams.get('id')
      if (id) return listed(held.recorded.filter(one => one.id === id))
      return listed(
        held.recorded.filter(one => state === 'recorded' || !(one.replaced || one.over))
      )
    },
    [`POST ${URL_}`]: (init: RequestInit | undefined) => {
      held.suggested = []
      return jsonResponse(
        decision(SUGGESTED, 2, { words: JSON.parse(String(init?.body)).words }),
        201
      )
    },
    [`DELETE ${URL_}/${SUGGESTED}`]: () => {
      held.suggested = []
      return new Response(null, { status: 204 })
    },
  }
  return { held, routes }
}

const open = (options: Parameters<typeof show>[0] = {}, items = [message(1), message(2)]) =>
  show({ items, ...options })

const box = () => screen.queryByRole('group', { name: /Suggested decision/ })
const row = (words: string) =>
  within(screen.getByRole('list', { name: 'Messages' }))
    .getByText(words)
    .closest('li') as HTMLElement

describe('the suggestion', () => {
  it('R3: stands under its message only, asked for once for the channel', async () => {
    const { routes } = server([old], [noticed])
    const { sent } = open({ routes })
    await messages()
    await waitFor(() => expect(box()).toBeInTheDocument())
    expect(row('message 2')).toContainElement(box())
    expect(row('message 1')).not.toContainElement(box())
    expect(box()).toHaveTextContent('Looks like a decision.')
    expect(sent('GET', URL_)).toHaveLength(1)
  })

  it('R3: recorded with own words and the guessed earlier one chosen', async () => {
    const { routes } = server([old], [noticed])
    const { sent, user } = open({ routes })
    await messages()
    await user.click(await screen.findByRole('button', { name: 'Record it' }))
    const dialog = await screen.findByRole('dialog', { name: 'Record as a decision' })
    expect(dialog).toHaveTextContent('message 2')
    await waitFor(() =>
      expect(within(dialog).getByRole('combobox', { name: 'Takes the place of' })).toHaveValue(
        EARLIER
      )
    )
    await user.type(within(dialog).getByLabelText(/In your own words/), 'Launch is on 14 January')
    await user.click(within(dialog).getByRole('button', { name: 'Record' }))
    await waitFor(() => expect(box()).not.toBeInTheDocument())
    expect(body(sent('POST', URL_)[0]?.[1])).toEqual({
      messageId: uuid(2),
      words: 'Launch is on 14 January',
      replacesId: EARLIER,
      lastDay: null,
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('R5: No takes it away, for good', async () => {
    const { routes } = server([old], [noticed])
    const { sent, user } = open({ routes })
    await messages()
    await user.click(await screen.findByRole('button', { name: 'No' }))
    await waitFor(() => expect(box()).not.toBeInTheDocument())
    expect(sent('DELETE', `${URL_}/${SUGGESTED}`)).toHaveLength(1)
  })

  it('R5: with nothing noticed (switched off, or a failure) there is no box', async () => {
    const { sent } = open({ routes: { [`GET ${URL_}`]: () => errorResponse(500, 'no') } })
    await messages()
    await waitFor(() => expect(sent('GET', URL_)).toHaveLength(1))
    expect(box()).not.toBeInTheDocument()
  })

  it('R3: a new one arrives with the channel’s nudge', async () => {
    const { held, routes } = server()
    const { queryClient, sent } = open({ routes })
    await messages()
    await waitFor(() => expect(sent('GET', URL_)).toHaveLength(1))
    held.suggested = [noticed]
    await act(() =>
      queryClient.invalidateQueries({ queryKey: [messagingDecisionsEntity(CHANNEL)] })
    )
    await waitFor(() => expect(box()).toBeInTheDocument())
  })

  it.each<[string, Partial<Channel>, 'guest' | 'member']>([
    ['a guest', { kind: 'private', name: 'deals', guestIds: [IDS.user] }, 'guest'],
    ['a private channel', { kind: 'private', name: 'deals' }, 'member'],
    ['a direct message', { kind: 'dm', name: null, people: [SAM] }, 'member'],
    ['someone who has not joined', { isMember: false }, 'member'],
  ])('R3: none is asked for by %s', async (_who, props, role) => {
    const { routes } = server([old], [noticed])
    const { sent } = open({ routes, props, role })
    await messages()
    await screen.findByText('message 2')
    expect(sent('GET', URL_)).toHaveLength(0)
    expect(box()).not.toBeInTheDocument()
  })
})

describe('the message’s menu', () => {
  const record = (words: string) =>
    within(row(words)).queryByRole('button', { name: 'Record as a decision' })

  it('R3: offers it on a person’s message, not on Echo’s or a deleted one', async () => {
    open({ props: { kind: 'private', name: 'deals' } }, [
      message(1),
      message(2, { deletedAt: new Date(), body: '' }),
      message(3, { author: null, echo: { state: 'answered', sources: [] } }),
    ])
    await messages()
    await screen.findByText('message 1')
    expect(screen.getAllByRole('button', { name: 'Record as a decision' })).toHaveLength(1)
    expect(record('message 1')).toBeInTheDocument()
  })

  it.each<[string, Partial<Channel>, 'guest' | 'member']>([
    ['a direct message', { kind: 'dm', name: null, people: [SAM] }, 'member'],
    ['a guest', { kind: 'private', name: 'deals', guestIds: [IDS.user] }, 'guest'],
    ['someone who has not joined', { isMember: false }, 'member'],
  ])('R3: not for %s', async (_who, props, role) => {
    open({ props, role })
    await messages()
    await screen.findByText('message 1')
    expect(screen.queryByRole('button', { name: 'Record as a decision' })).not.toBeInTheDocument()
  })

  it('R3: records from the menu, in a thread too, with nothing replaced', async () => {
    const { routes } = server()
    const root = message(1, {
      thread: {
        replyCount: 1,
        lastSeq: 1,
        lastReplyAt: new Date(),
        repliers: [],
        unread: false,
      },
    })
    const { sent, user } = show({
      route: `/channels/${CHANNEL}?thread=${root.id}`,
      items: [root],
      replies: [mine(5, { rootId: root.id })],
      routes,
    })
    const panel = await thread()
    const reply = (await within(panel).findByText('message 5')).closest('li') as HTMLElement
    await user.click(within(reply).getByRole('button', { name: 'Record as a decision' }))
    const dialog = await screen.findByRole('dialog', { name: 'Record as a decision' })
    await user.click(within(dialog).getByRole('button', { name: 'Record' }))
    await waitFor(() => expect(sent('POST', URL_)).toHaveLength(1))
    expect(body(sent('POST', URL_)[0]?.[1])).toEqual({
      messageId: uuid(5),
      words: null,
      replacesId: null,
      lastDay: null,
    })
  })
})

describe('the list', () => {
  const later = decision(LATER, 30, {
    words: 'Launch is on 14 January',
    replaces: { id: EARLIER, text: 'Launch is on 7 January' },
  })
  const replaced = { ...old, replaced: true }
  const panel = () => screen.findByRole('complementary', { name: 'Decisions' })

  const showPast = /Show replaced and past decisions/

  it('R3: opens from the head with those that hold, and on request a replaced one struck through with a link', async () => {
    const { routes } = server([later, replaced])
    const { user } = open({ routes })
    await user.click(await screen.findByRole('button', { name: 'Decisions' }))
    const list = await within(await panel()).findByRole('list', { name: 'Decisions' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    await user.click(screen.getByRole('checkbox', { name: showPast }))
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(2))
    const [first, second] = within(list).getAllByRole('listitem') as [HTMLElement, HTMLElement]
    expect(first).toHaveTextContent('Launch is on 14 January')
    expect(first).toHaveTextContent('said by Sam Other, recorded by Me')
    expect(within(second).getByText('Launch is on 7 January').tagName).toBe('S')
    expect(within(second).getByRole('link', { name: 'See the later one' })).toHaveAttribute(
      'href',
      `/channels/${CHANNEL}?message=30`
    )
    expect(within(first).getByRole('link', { name: 'See the message' })).toHaveAttribute(
      'href',
      `/channels/${CHANNEL}?message=30`
    )
  })

  it('R3: its words are changed and it is removed by people in the channel', async () => {
    const { routes } = server([old])
    const { sent, user } = open({
      route: `/channels/${CHANNEL}?decisions=`,
      routes: {
        ...routes,
        [`PATCH ${URL_}/${EARLIER}`]: old,
        [`DELETE ${URL_}/${EARLIER}`]: () => new Response(null, { status: 204 }),
      },
    })
    await user.click(await screen.findByRole('button', { name: /^Edit decision/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Change decision' })
    const words = within(dialog).getByLabelText(/In your own words/)
    await user.clear(words)
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent('PATCH', `${URL_}/${EARLIER}`)).toHaveLength(1))
    expect(body(sent('PATCH', `${URL_}/${EARLIER}`)[0]?.[1])).toEqual({
      words: null,
      replacesId: null,
      lastDay: null,
    })
    await user.click(screen.getByRole('button', { name: /^Remove decision/ }))
    await user.click(await screen.findByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(sent('DELETE', `${URL_}/${EARLIER}`)).toHaveLength(1))
  })

  it('R3: says how to record one when there are none', async () => {
    const { routes } = server([])
    open({ route: `/channels/${CHANNEL}?decisions=`, routes })
    expect(await within(await panel()).findByText('No current decisions')).toBeInTheDocument()
    expect(await panel()).toHaveTextContent('Record as a decision')
  })

  it('R3: a direct message has no list and asks for none', async () => {
    const { sent } = open({
      route: `/channels/${CHANNEL}?decisions=`,
      props: { kind: 'dm', name: null, people: [SAM] },
      routes: { [`GET ${API}/presence`]: { mine: { hidden: false, status: null }, items: [] } },
    })
    await messages()
    expect(screen.queryByRole('button', { name: 'Decisions' })).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(sent('GET', URL_)).toHaveLength(0)
  })
})

describe('a decision for one occasion', () => {
  it('says until when it holds, or that it is over', async () => {
    const { routes } = server([
      decision(EARLIER, 20, { words: 'The pub on Friday', lastDay: '2027-01-01', over: true }),
      decision(LATER, 21, { words: 'Demo on the 5th', lastDay: '2027-01-05' }),
    ])
    const { user } = open({ routes })
    await messages()
    await user.click(screen.getByRole('button', { name: 'Decisions' }))
    const rows = () =>
      within(screen.getByRole('list', { name: 'Decisions' })).getAllByRole('listitem')
    await screen.findByRole('list', { name: 'Decisions' })
    expect(rows()).toHaveLength(1)
    await user.click(screen.getByRole('checkbox', { name: /past decisions/ }))
    await waitFor(() => expect(rows()).toHaveLength(2))
    expect(rows()[0]).toHaveTextContent(/Over\. It held until 1 Jan/)
    expect(rows()[1]).toHaveTextContent(/Holds until 5 Jan/)
  })

  it('shows Echo’s guess of the day, which whoever records it may take away', async () => {
    const { routes } = server([old], [{ ...noticed, lastDay: '2027-01-01' }])
    const { sent, user } = open({ routes })
    await messages()
    await waitFor(() => expect(box()).toHaveTextContent(/Looks like a decision, until 1 Jan/))
    await user.click(screen.getByRole('button', { name: 'Record it' }))
    const day = screen.getByLabelText(/Holds until/)
    expect(day).toHaveValue('2027-01-01')
    await user.clear(day)
    await user.click(screen.getByRole('button', { name: 'Record' }))
    await waitFor(() => expect(sent('POST', URL_)).toHaveLength(1))
    expect(body(sent('POST', URL_)[0]?.[1])).toMatchObject({ lastDay: null })
  })
})

describe('the mark on a message', () => {
  const marks = {
    [`GET ${URL_}/marks`]: {
      items: [
        { id: EARLIER, messageId: uuid(1), holds: false },
        { id: LATER, messageId: uuid(2), holds: true },
      ],
    },
  }

  it('says which are decisions and which no longer hold, and opens that one', async () => {
    const { routes } = server([
      decision(LATER, 2, { words: 'Launch is on 14 January' }),
      decision(EARLIER, 1, { replaced: true }),
    ])
    const { user } = open({ routes: { ...routes, ...marks } }, [message(1), message(2), message(3)])
    await messages()
    const mark = await within(row('message 2')).findByRole('button', { name: 'Decision' })
    expect(within(row('message 1')).getByRole('button', { name: 'Past decision' })).toBeVisible()
    expect(
      within(row('message 3')).queryByRole('button', { name: /decision$/ })
    ).toHaveAccessibleName('Record as a decision')
    // One message is one decision: it is not offered again.
    expect(
      within(row('message 2')).queryByRole('button', { name: 'Record as a decision' })
    ).toBeNull()
    await user.click(mark)
    const list = await screen.findByRole('list', { name: 'Decisions' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(list).toHaveTextContent('Launch is on 14 January')
    await user.click(screen.getByRole('button', { name: 'All decisions' }))
    expect(await screen.findByRole('checkbox', { name: /Show replaced/ })).toBeVisible()
  })

  it('is not shown to a guest, nor asked for', async () => {
    const { sent } = open({ role: 'guest', routes: marks })
    await messages()
    expect(screen.queryByRole('button', { name: 'Decision' })).toBeNull()
    expect(sent('GET', `${URL_}/marks`)).toHaveLength(0)
  })
})
