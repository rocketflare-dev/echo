import { SideNav } from '@rocketflare/kit-sdk/ui-kit'
import {
  errorResponse,
  IDS,
  jsonResponse,
  makeSession,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { messagingUi } from '@/messaging/ui'
import { channelKeys, mentionKeys } from '@/messaging/ui/query-keys'
import {
  API,
  BASE,
  body,
  CHANNEL,
  caretAt,
  channel,
  message,
  messages,
  mine,
  paginated,
  place,
  reply,
  SAM,
  said,
  show,
  typeIn,
  uuid,
  write,
} from './harness'

const ANA = { id: uuid(900_020), name: 'Ana Ito', email: 'ana@example.test', avatarUrl: null }
const ANA2 = { ...ANA, id: uuid(900_021), email: 'ana.two@example.test' }

afterEach(() => vi.unstubAllGlobals())

const box = () => screen.findByRole('combobox', { name: 'Message #general' })
const type = (field: HTMLElement, value: string) => write(field, value)

const sendRoute = (notInChannel: { id: string; name: string | null }[] = []) => ({
  [`POST ${BASE}/messages`]: (init: RequestInit | undefined) => {
    const { clientId, body: text } = body(init)
    return jsonResponse({ ...mine(5, { clientId, body: text }), notInChannel }, 201)
  },
})

describe('writing a mention', () => {
  it('R3 @ offers people in the channel first; Enter picks and does not send', async () => {
    const { sent } = show({ members: [ANA], people: [SAM, ANA], routes: sendRoute() })
    const field = await box()
    type(field, 'hi @')
    await screen.findByRole('option', { name: /Sam Other.*not in this channel/ })
    const options = screen.getAllByRole('option')
    expect(options.map(o => o.textContent)).toEqual([
      expect.stringContaining('@Echo'),
      expect.stringContaining('Ana Ito'),
      expect.stringContaining('Sam Other'),
      expect.stringContaining('channel'),
    ])
    expect(field).toHaveAttribute('aria-activedescendant', options[0]?.id)
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(said(field)).toBe('hi @Ana Ito ')
    expect(sent('POST', `${BASE}/messages`)).toHaveLength(0)
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe(`hi <@${ANA.id}> `)
  })

  it('the buttons in the message box put an emoji and an @ where the caret was', async () => {
    show({ members: [ANA], people: [ANA], routes: sendRoute() })
    const field = await box()
    type(field, 'hello world')
    caretAt(field, 5)
    fireEvent.click(screen.getByRole('button', { name: 'Add an emoji' }))
    const list = await screen.findByRole('list', { name: 'Emoji' })
    fireEvent.click(within(list).getAllByRole('button')[0] as HTMLElement)
    const chosen = within(list).getAllByRole('button')[0]?.textContent ?? ''
    await waitFor(() => expect(field).toHaveFocus())
    expect(said(field)).toBe(`hello${chosen} world`)

    // After a word it is given a space: `word@` is an address, not a mention.
    fireEvent.click(screen.getByRole('button', { name: 'Mention someone' }))
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Ana Ito/ }))
    expect(said(field)).toContain(`hello${chosen} @Ana Ito`)
  })

  describe('# links to a channel', () => {
    const OPEN = uuid(900_101)
    const CLUB = uuid(900_102)
    const href = (id: string) => `${window.location.origin}/channels/${id}`
    const browse = {
      [`GET ${API}/channels/browse`]: {
        items: [
          { id: uuid(900_103), name: 'old-designs', memberCount: 1, isMember: false },
          { id: OPEN, name: 'design', memberCount: 2, isMember: false },
          { id: uuid(900_104), name: 'sales', memberCount: 2, isMember: false },
        ],
        pagination: { page: 1, pageSize: 20, total: 3, totalPages: 1 },
      },
    }

    it('offers the channels anyone may open; Enter picks, and it is sent as a link', async () => {
      const { sent } = show({ routes: { ...sendRoute(), ...browse } })
      const field = await box()
      type(field, 'see #des')
      const list = await screen.findByRole('listbox', { name: 'Channels to link to' })
      expect(
        within(list)
          .getAllByRole('option')
          .map(o => o.textContent)
      ).toEqual(['#design', '#old-designs'])
      await waitFor(() => {
        fireEvent.keyDown(field, { key: 'Enter' })
        expect(said(field)).toBe('see #design ')
      })
      expect(sent('POST', `${BASE}/messages`)).toHaveLength(0)
      fireEvent.keyDown(field, { key: 'Enter' })
      await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
      expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe(
        `see [#design](${href(OPEN)}) `
      )
    })

    it('where people from outside read, offers only community channels the writer is in', async () => {
      const { sent } = show({
        props: { community: true, name: 'rocketflare' },
        routes: {
          ...browse,
          [`GET ${API}/channels`]: {
            items: [
              channel({ community: true, name: 'rocketflare' }),
              channel({ id: CLUB, community: true, name: 'plugins' }),
              channel({ id: OPEN, name: 'design' }),
              channel({ id: uuid(900_105), kind: 'private', name: 'deals' }),
            ],
          },
        },
      })
      const field = await screen.findByRole('combobox', { name: 'Message #rocketflare' })
      type(field, '#')
      const list = await screen.findByRole('listbox', { name: 'Channels to link to' })
      expect(
        within(list)
          .getAllByRole('option')
          .map(o => o.textContent)
      ).toEqual(['#rocketflare', '#plugins'])
      expect(sent('GET', `${API}/channels/browse`)).toHaveLength(0)
    })

    it('is drawn as a link that opens here, and one to elsewhere is not taken for it', async () => {
      show({
        items: [
          message(1, {
            body: `[#design](${href(OPEN)}) and [#design](https://elsewhere.test/channels/${OPEN})`,
          }),
        ],
      })
      const [here, elsewhere] = await screen.findAllByRole('link', { name: '#design' })
      expect(here).toHaveAttribute('href', `/channels/${OPEN}`)
      expect(here).not.toHaveAttribute('target')
      expect(elsewhere).toHaveAttribute('target', '_blank')
    })
  })

  it('R3 Enter never picks from the last answer while the next is on its way', async () => {
    let release = () => {}
    const { fetchMock, sent } = show({ routes: sendRoute() })
    const answer = fetchMock.getMockImplementation()
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://x')
      if (url.pathname !== `${API}/people`) return (await answer?.(input, init)) as Response
      const q = url.searchParams.get('q')
      if (q) await new Promise<void>(resolve => (release = resolve))
      return jsonResponse({ items: q === 'zed' ? [] : [ANA, SAM] })
    })
    const field = await box()
    type(field, '@')
    await screen.findByRole('option', { name: /Ana Ito/ })
    type(field, '@Sam')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(said(field)).toBe('@Sam Other ')
    type(field, '@Sam Other @zed')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(sent('POST', `${BASE}/messages`)).toHaveLength(0)
    release()
  })

  it('R3 two people of one name stay the right person', async () => {
    const { sent } = show({ members: [ANA, ANA2], routes: sendRoute() })
    const field = await box()
    type(field, '@Ana')
    fireEvent.mouseDown(await screen.findByRole('option', { name: /ana\.two@/ }))
    type(field, '@Ana Ito and @Ana')
    fireEvent.mouseDown(await screen.findByRole('option', { name: /ana@example/ }))
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe(
      `<@${ANA2.id}> and <@${ANA.id}> `
    )
  })

  it('R3 Esc closes the list and Tab picks; a draft keeps its mentions', async () => {
    const { sent, user } = show({ members: [ANA], routes: sendRoute() })
    const field = await box()
    type(field, '@')
    await screen.findByRole('option', { name: /Ana/ })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    type(field, '')
    type(field, '@')
    await screen.findByRole('option', { name: /Ana/ })
    // Past Echo, which is first.
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    fireEvent.keyDown(field, { key: 'Tab' })
    expect(said(field)).toBe('@Ana Ito ')
    await user.click(screen.getByRole('link', { name: 'Browse channels' }))
    await user.click(await screen.findByRole('link', { name: /general/ }))
    expect(said(await box())).toBe('@Ana Ito ')
    fireEvent.keyDown(await box(), { key: 'Enter' })
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe(`<@${ANA.id}> `)
  })

  it('R11 @channel is offered to those who may, and shown with the reason to others', async () => {
    const { sent } = show({ props: { canMentionChannel: false }, routes: sendRoute() })
    const field = await box()
    type(field, '@chan')
    const option = await screen.findByRole('option', { name: /channel/ })
    expect(option).toHaveAttribute('aria-disabled', 'true')
    expect(option).toHaveTextContent('more than 50 people, only its creator, owners and admins')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(said(field)).toBe('@chan')
    expect(sent('POST', `${BASE}/messages`)).toHaveLength(0)
  })

  it('R11 picking @channel sends its token', async () => {
    const { sent } = show({ routes: sendRoute() })
    const field = await box()
    type(field, '@ch')
    await screen.findByRole('option', { name: /Everyone in this channel/ })
    fireEvent.keyDown(field, { key: 'Enter' })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe('<@channel> ')
  })

  it('R11 a refused @channel stays as Not sent, with why', async () => {
    show({
      routes: {
        [`POST ${BASE}/messages`]: () =>
          errorResponse(403, 'Only admins may use @channel here', 'channel_mention_limited'),
      },
    })
    const field = await box()
    write(field, 'hello all')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(await screen.findByText('Only admins may use @channel here')).toBeVisible()
  })

  it('R3 editing shows names and sends tokens back', async () => {
    const { sent } = show({
      items: [mine(1, { body: `ask <@${ANA.id}>`, mentions: [ANA] })],
      routes: {
        [`PATCH ${BASE}/messages/${uuid(1)}`]: (init: RequestInit | undefined) => ({
          ...mine(1, { rev: 2, body: body(init).body, mentions: [ANA] }),
          notInChannel: [],
        }),
      },
    })
    const edit = async (change: (editor: HTMLElement) => void) => {
      fireEvent.click(await screen.findByRole('button', { name: 'Edit message' }))
      const editor = await screen.findByRole('combobox', { name: 'Edit your message' })
      change(editor)
      fireEvent.keyDown(editor, { key: 'Enter' })
    }
    await edit(editor => {
      expect(said(editor)).toBe('ask @Ana Ito')
      caretAt(editor, 0)
      typeIn(editor, 'please ')
    })
    await waitFor(() => expect(sent('PATCH', `${BASE}/messages/${uuid(1)}`)).toHaveLength(1))
    expect(body(sent('PATCH', `${BASE}/messages/${uuid(1)}`)[0]?.[1]).body).toBe(
      `please ask <@${ANA.id}>`
    )
  })
})

describe('reading mentions', () => {
  it('R3 mentions are chips with names; mine and @channel stand out; text is never HTML', async () => {
    show({
      items: [
        message(1, {
          body: `<@${ANA.id}> <@${IDS.user}> <@${ANA2.id}> <@channel> <b>bold</b>`,
          mentions: [ANA, { id: IDS.user, name: 'Me' }],
        }),
      ],
    })
    const list = await messages()
    expect(within(list).getByText('@Ana Ito')).toHaveAttribute('data-mention', 'other')
    expect(within(list).getByText('@Me')).toHaveAttribute('data-mention', 'me')
    expect(within(list).getByText('@someone')).toBeVisible()
    expect(within(list).getByText('@channel')).toHaveAttribute('data-mention', 'me')
    expect(within(list).getByText('<b>bold</b>')).toBeVisible()
  })

  it('a web address opens in a new tab, and tells the other site nothing', async () => {
    show({ items: [message(1, { body: 'see https://a.test/x.' })] })
    const link = within(await messages()).getByRole('link', { name: 'https://a.test/x' })
    expect(link).toHaveAttribute('href', 'https://a.test/x')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('R3 the Mentions page lists each with where and who, and links to the message or reply', async () => {
    const item = { channel: place, viaChannel: false, unread: true }
    show({
      route: '/mentions',
      routes: {
        [`GET ${API}/mentions`]: paginated(
          [
            { ...item, message: message(4, { body: `<@${ANA.id}> look`, mentions: [ANA] }) },
            { ...item, unread: false, viaChannel: true, message: reply(2) },
          ],
          { unreadCount: 1 }
        ),
      },
    })
    const first = await screen.findByRole('link', {
      // The name is a chip of its own; jsdom drops the space beside it, a browser reads it.
      name: /general.*Sam Other.*New.*@Ana Ito ?look/,
    })
    expect(first).toHaveAttribute('href', `/channels/${CHANNEL}?message=4`)
    const second = screen.getByRole('link', { name: /reply 2.*everyone in the channel/ })
    expect(second).toHaveAttribute('href', `/channels/${CHANNEL}?thread=${uuid(1)}&message=2`)
  })

  it('R3 an empty Mentions page says what will appear, and the nav counts unread ones', async () => {
    show({
      route: '/mentions',
      routes: { [`GET ${API}/mentions`]: paginated([], { unreadCount: 0 }) },
    })
    expect(await screen.findByText(/Messages that mention you or @channel/)).toBeVisible()
    const source = messagingUi.navBadges?.['messaging:mentions']
    expect(source?.count?.({ unreadCount: 3 })).toBe(3)
  })

  it('R3 a link to a message opens the channel around it and marks it', async () => {
    const { sent } = show({
      route: `/channels/${CHANNEL}?message=2`,
      items: [message(1), message(2), message(3)],
    })
    expect((await screen.findByText('message 2')).closest('li')).toHaveAttribute('data-target')
    expect(String(sent('GET', `${BASE}/messages`)[0]?.[0])).toContain('around=2')
  })

  it('R3 the list shows the number of unread mentions, and opening reads them', async () => {
    const { sent } = show({ items: [message(1)], props: { unreadMentions: 2 } })
    expect(await screen.findByRole('link', { name: /general.*2 unread mentions/ })).toBeVisible()
    await waitFor(() => expect(sent('POST', `${BASE}/read`)).toHaveLength(1))
  })

  it('R14 a deleted message shows no mentions', async () => {
    show({ items: [message(1, { body: '', deletedAt: new Date(), mentions: [ANA] })] })
    expect(await screen.findByText('Message deleted')).toBeVisible()
    expect(screen.queryByText('@Ana Ito')).not.toBeInTheDocument()
  })
})

describe('mentioning someone outside', () => {
  const outside = [{ id: ANA.id, name: 'Ana' }]
  const send = async (label = 'Message #general') => {
    const field = await screen.findByRole('combobox', { name: label })
    write(field, 'hello')
    fireEvent.keyDown(field, { key: 'Enter' })
  }

  it('R12 only the author is told, with a button that adds them', async () => {
    const { sent, user } = show({
      routes: {
        ...sendRoute(outside),
        [`POST ${BASE}/members`]: { items: [] },
      },
    })
    await send()
    expect(
      await screen.findByText('Ana is not in this channel, so this has not reached them.')
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Add to channel' }))
    await waitFor(() => expect(screen.queryByText(/has not reached them/)).not.toBeInTheDocument())
    expect(body(sent('POST', `${BASE}/members`)[0]?.[1])).toEqual({ userIds: [ANA.id] })
  })

  it('R12 it can be dismissed', async () => {
    const { user } = show({ routes: sendRoute(outside) })
    await send()
    await user.click(await screen.findByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText(/has not reached them/)).not.toBeInTheDocument()
  })

  it('R12 in a direct message there is no button', async () => {
    show({ props: { kind: 'dm', name: null, people: [SAM] }, routes: sendRoute(outside) })
    await send('Message Sam Other')
    expect(await screen.findByText(/has not reached them/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Add to channel' })).not.toBeInTheDocument()
  })
})

describe('a mention that arrives by an edit', () => {
  it('R3 is read when its message already was, and never past what was seen', async () => {
    const server = { unreadMentions: 0, lastSeq: 1 }
    const { sent, queryClient } = show({
      items: [message(1)],
      routes: { [`GET ${BASE}`]: () => jsonResponse(channel(server)) },
    })
    await messages()
    await box()
    expect(sent('POST', `${BASE}/read`)).toHaveLength(0)
    server.unreadMentions = 1
    server.lastSeq = 7
    await act(() => queryClient.invalidateQueries({ queryKey: channelKeys.all }))
    await waitFor(() => expect(sent('POST', `${BASE}/read`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/read`)[0]?.[1])).toEqual({ seq: 1 })
  })
})

it('R3 the Mentions badge catches up when the live connection returns (the edit to useNavBadges)', async () => {
  stubFetch({ [`GET ${API}/mentions/unread`]: { unreadCount: 3 } })
  const { queryClient } = renderWithProviders(<SideNav />, { session: makeSession() })
  expect(await screen.findByRole('link', { name: /Mentions.*3 unread/ })).toBeInTheDocument()
  const badge = queryClient.getQueryCache().find({ queryKey: mentionKeys.unreadCount() })
  expect(badge?.meta).toEqual({ refetchOnSocketOpen: true })
})
