import {
  IDS,
  makeSession,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import {
  BLOCKED_MESSAGE_WORDS,
  DIRECT_MESSAGE_CLOSED,
  DIRECT_MESSAGE_CLOSED_WORDS,
} from '@rocketflare/shared/blocking/index'
import { MESSAGING_TYPING_ENTITY } from '@rocketflare/shared/messaging/index'
import { QueryClient } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { BlockedPeople } from '@/messaging/ui/blocking/BlockedPeople'
import { blockKeys, typingKeys } from '@/messaging/ui/query-keys'
import { takeTyping } from '@/messaging/ui/typing/typing'
import {
  API,
  BASE,
  CHANNEL,
  message,
  messages,
  mine,
  pressEnter,
  SAM,
  show,
  write,
} from './harness'

const sams = { ...SAM }
const blocked = { [`GET ${API}/blocks`]: { items: [sams] } }
const file = {
  id: '00000000-0000-4000-8000-000000000777',
  name: 'plan.pdf',
  contentType: 'application/pdf',
  sizeBytes: 10,
  width: null,
  height: null,
}
const profile = { [`GET ${API}/people/${SAM.id}`]: { ...SAM, role: 'member' } }
const dm = { kind: 'dm' as const, name: null, people: [sams] }

describe('blocking', () => {
  it('R1: covers a blocked person’s message, its files and reactions, until shown', async () => {
    const { user } = show({
      items: [
        message(1, {
          body: 'secret words',
          files: [file],
          reactions: [{ emoji: '👍', count: 1, mine: false, names: ['Me'] } as never],
        }),
        message(2, { body: 'and more' }),
        mine(3, { body: 'my own' }),
      ],
      routes: blocked,
    })
    const list = await messages()
    await waitFor(() => expect(within(list).getAllByText(BLOCKED_MESSAGE_WORDS)).toHaveLength(2))
    expect(within(list).getByText('my own')).toBeInTheDocument()
    expect(screen.queryByText('secret words')).not.toBeInTheDocument()
    expect(screen.queryByText(/plan\.pdf/)).not.toBeInTheDocument()
    expect(screen.queryByText('👍')).not.toBeInTheDocument()
    expect(within(list).queryByText(SAM.name)).not.toBeInTheDocument()

    await user.click(within(list).getAllByRole('button', { name: 'Show' })[0] as HTMLElement)
    expect(within(list).getByText('secret words')).toBeInTheDocument()
    expect(within(list).getByText(SAM.name)).toBeInTheDocument()
    await user.click(within(list).getByRole('button', { name: 'Hide' }))
    expect(screen.queryByText('secret words')).not.toBeInTheDocument()
  })

  it('R1: covers the line quoting a blocked person’s message', async () => {
    show({
      items: [
        mine(1, {
          body: '@echo what is this',
          about: {
            id: SAM.id,
            rootId: null,
            seq: 9,
            author: SAM.name,
            authorId: SAM.id,
            text: 'quoted',
            deleted: false,
          },
        }),
      ],
      routes: blocked,
    })
    expect(await screen.findByText(BLOCKED_MESSAGE_WORDS)).toBeInTheDocument()
    expect(screen.queryByText(/quoted/)).not.toBeInTheDocument()
  })

  it('R1: covers it on the Mentions page', async () => {
    show({
      route: '/mentions',
      routes: {
        ...blocked,
        [`GET ${API}/mentions`]: {
          items: [
            {
              channel: { id: CHANNEL, kind: 'public', name: 'general', people: [] },
              message: message(1, { body: 'at you' }),
              viaChannel: false,
              unread: false,
            },
          ],
          pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          unreadCount: 0,
        },
      },
    })
    expect(await screen.findByText(BLOCKED_MESSAGE_WORDS)).toBeInTheDocument()
    expect(screen.queryByText('at you')).not.toBeInTheDocument()
  })

  it('R4: blocks from the profile after asking, in plain words', async () => {
    const { user, sent } = show({
      route: `/channels/${CHANNEL}?profile=${SAM.id}`,
      items: [message(1)],
      routes: {
        ...profile,
        [`PUT ${API}/blocks/${SAM.id}`]: () => new Response(null, { status: 204 }),
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Block' }))
    expect(
      screen.getByText(/their messages will be covered\. They aren't told/)
    ).toBeInTheDocument()
    expect(sent('PUT', `${API}/blocks/${SAM.id}`)).toHaveLength(0)
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Block' }))
    await waitFor(() => expect(sent('PUT', `${API}/blocks/${SAM.id}`)).toHaveLength(1))
  })

  it('R4: puts Unblock in place of the message box of a direct message with them', async () => {
    const { user, sent } = show({
      props: dm,
      items: [message(1)],
      routes: {
        ...blocked,
        [`DELETE ${API}/blocks/${SAM.id}`]: () => new Response(null, { status: 204 }),
      },
    })
    expect(await screen.findByText(`You blocked ${SAM.name}`)).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Unblock' }))
    await waitFor(() => expect(sent('DELETE', `${API}/blocks/${SAM.id}`)).toHaveLength(1))
  })

  it('R4: says a closed direct message is closed, with no Retry and no word of who blocked', async () => {
    show({
      props: dm,
      items: [message(1)],
      routes: {
        [`POST ${BASE}/messages`]: () =>
          Response.json(
            { error: 'closed', statusCode: 403, code: DIRECT_MESSAGE_CLOSED },
            { status: 403 }
          ),
      },
    })
    const box = await screen.findByRole('combobox')
    write(box, 'hello')
    pressEnter(box)
    expect((await screen.findAllByText(DIRECT_MESSAGE_CLOSED_WORDS)).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.queryByText(/You blocked/)).not.toBeInTheDocument()
  })

  it('R4: shows nothing of a blocked person typing', () => {
    const client = new QueryClient()
    client.setQueryData(blockKeys.list(), { items: [sams] })
    const event = {
      type: 'entity.changed',
      payload: {
        entity: MESSAGING_TYPING_ENTITY,
        channelId: CHANNEL,
        rootId: null,
        person: { id: SAM.id, name: SAM.name },
      },
    }
    expect(takeTyping(event, { queryClient: client, userId: IDS.user })).toBe(true)
    expect(client.getQueryData(typingKeys.in(CHANNEL, null))).toBeUndefined()
  })

  it('R1: lists the people blocked on the account page, and nothing when there are none', async () => {
    const held = { items: [sams] }
    stubFetch({
      [`GET ${API}/blocks`]: () => held,
      [`DELETE ${API}/blocks/${SAM.id}`]: () => {
        held.items = []
        return new Response(null, { status: 204 })
      },
    })
    renderWithProviders(<BlockedPeople />, { session: makeSession() })
    await userEvent.click(await screen.findByRole('button', { name: `Unblock ${SAM.name}` }))
    expect(await screen.findByText(/You haven't blocked anyone/)).toBeInTheDocument()
  })
})
