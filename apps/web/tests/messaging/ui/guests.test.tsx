/** Guests in a conversation: inviting one, saying who they are, and what a guest is not offered. */
import {
  errorResponse,
  IDS,
  jsonResponse,
  makeSession,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MembersModal } from '@/messaging/ui/channels/MembersModal'
import { channelKeys } from '@/messaging/ui/query-keys'
import {
  API,
  BASE,
  body,
  CHANNEL,
  channel,
  message,
  messages,
  mine,
  place,
  SAM,
  show,
  uuid,
  write,
} from './harness'

const PRIVATE = { kind: 'private', name: 'deals' } as const
const WITH_SAM = { ...PRIVATE, guestIds: [SAM.id] }
const GINA = 'gina@outside.test'
const WARNING = /read everything already said in this channel, files included/

const invitation = (n: number, canManage: boolean) => ({
  id: uuid(700 + n),
  email: `waiting${n}@outside.test`,
  invitedByName: 'Sam Other',
  expiresAt: new Date(Date.UTC(2027, 0, 5)).toISOString(),
  canManage,
})

afterEach(() => vi.unstubAllGlobals())

const openMembers = async (user: ReturnType<typeof show>['user']) => {
  await user.click(await screen.findByRole('button', { name: 'Members' }))
  return within(await screen.findByRole('dialog', { name: 'Members' }))
}

describe('inviting someone from outside', () => {
  const waiting = { [`GET ${BASE}/guests`]: { items: [invitation(1, true), invitation(2, false)] } }

  it('R1: a member is warned what they will read before sending, and told the email is on its way', async () => {
    const { user, sent } = show({
      props: PRIVATE,
      routes: {
        ...waiting,
        [`POST ${BASE}/guests`]: () => jsonResponse({ outcome: 'invited' }, 201),
      },
    })
    const dialog = await openMembers(user)
    await user.click(dialog.getByRole('button', { name: 'Invite someone from outside' }))
    expect(dialog.getByText(WARNING)).toBeVisible()
    expect(sent('POST', `${BASE}/guests`)).toHaveLength(0)
    await user.type(dialog.getByRole('textbox', { name: 'Their email address' }), GINA)
    await user.click(dialog.getByRole('button', { name: 'Send invitation' }))
    expect(await dialog.findByText(`An email is on its way to ${GINA}.`)).toBeVisible()
    expect(body(sent('POST', `${BASE}/guests`)[0]?.[1])).toEqual({ email: GINA })
  })

  it('R3: a public channel’s members invite too, told that what Echo answered there is read as well', async () => {
    const { user } = show({ props: { kind: 'public', name: 'general' }, routes: waiting })
    const dialog = await openMembers(user)
    await user.click(dialog.getByRole('button', { name: 'Invite someone from outside' }))
    expect(dialog.getByText(WARNING)).toBeVisible()
    expect(dialog.getByText(/what Echo has answered here, which may draw on other/)).toBeVisible()
  })

  it('R3: one who has not joined a public channel is not offered it', async () => {
    const { user } = show({ props: { kind: 'public', name: 'general', isMember: false } })
    const dialog = await openMembers(user)
    expect(dialog.queryByRole('button', { name: 'Invite someone from outside' })).toBeNull()
  })

  it('R1: in a public channel a guest can be removed, and a colleague not', async () => {
    const ana = { id: uuid(900_020), name: 'Ana Team', email: '', avatarUrl: null }
    const { user, sent } = show({
      props: { kind: 'public', name: 'general', guestIds: [SAM.id], canRemoveGuests: true },
      members: [SAM, ana],
      routes: {
        ...waiting,
        [`DELETE ${BASE}/members/${SAM.id}`]: () => new Response(null, { status: 204 }),
      },
    })
    const dialog = await openMembers(user)
    await user.click(await dialog.findByRole('button', { name: 'Remove Sam Other' }))
    expect(dialog.queryByRole('button', { name: 'Remove Ana Team' })).toBeNull()
    expect(dialog.queryByRole('button', { name: /files for/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(sent('DELETE', `${BASE}/members/${SAM.id}`)).toHaveLength(1))
  })

  it('R1: an address that is a guest already is said to be in the channel now', async () => {
    const { user } = show({
      props: PRIVATE,
      routes: {
        ...waiting,
        [`POST ${BASE}/guests`]: () => jsonResponse({ outcome: 'added' }, 201),
      },
    })
    const dialog = await openMembers(user)
    await user.click(dialog.getByRole('button', { name: 'Invite someone from outside' }))
    await user.type(dialog.getByRole('textbox', { name: 'Their email address' }), GINA)
    await user.click(dialog.getByRole('button', { name: 'Send invitation' }))
    expect(await dialog.findByText(`${GINA} is in the channel now.`)).toBeVisible()
  })

  it.each([
    [409, 'already_member', /already belongs to someone on this workspace’s team/],
    [409, 'already_invited', /already invited to join the workspace’s team/],
    [429, 'rate_limited', /Too many invitations just now/],
    [403, 'guests_cannot', /Guests cannot invite people/],
    [403, 'forbidden', /You cannot invite people to this channel/],
  ])('R1: a %i %s refusal is put in plain words', async (status, code, words) => {
    const { user } = show({
      props: PRIVATE,
      routes: {
        ...waiting,
        [`POST ${BASE}/guests`]: () => errorResponse(status, 'server words', code),
      },
    })
    const dialog = await openMembers(user)
    await user.click(dialog.getByRole('button', { name: 'Invite someone from outside' }))
    await user.type(dialog.getByRole('textbox', { name: 'Their email address' }), GINA)
    await user.click(dialog.getByRole('button', { name: 'Send invitation' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent(words)
  })

  it('R1: waiting invitations offer Send again and Withdraw only to who may', async () => {
    const one = invitation(1, true)
    const { user, sent } = show({
      props: PRIVATE,
      routes: {
        ...waiting,
        [`POST ${BASE}/guests/${one.id}/resend`]: () => new Response(null, { status: 204 }),
        [`DELETE ${BASE}/guests/${one.id}`]: () => new Response(null, { status: 204 }),
      },
    })
    const dialog = await openMembers(user)
    const list = within(await dialog.findByRole('list', { name: 'Waiting invitations' }))
    expect(list.getByText('waiting2@outside.test')).toBeVisible()
    expect(list.getAllByRole('button')).toHaveLength(2)
    await user.click(list.getByRole('button', { name: `Send again to ${one.email}` }))
    expect(await list.findByText('Sent again.')).toBeVisible()
    await user.click(list.getByRole('button', { name: `Withdraw the invitation to ${one.email}` }))
    await waitFor(() => expect(sent('DELETE', `${BASE}/guests/${one.id}`)).toHaveLength(1))
  })

  it.each([
    ['community', channel({ kind: 'public', community: true })],
    ['direct message', channel({ kind: 'dm', name: null, people: [SAM] })],
  ])('R1: is not offered in a %s conversation', async (_kind, one) => {
    const fetch = stubFetch({ [`GET ${BASE}/members`]: { items: [] } })
    renderWithProviders(<MembersModal channel={one} onClose={() => {}} />, {
      session: makeSession(),
    })
    await screen.findByRole('list', { name: 'Members' })
    expect(screen.queryByRole('button', { name: 'Invite someone from outside' })).toBeNull()
    expect(fetch.mock.calls.some(([url]) => String(url).includes('/guests'))).toBe(false)
  })
})

describe('saying who is from outside', () => {
  const inChannel = { props: WITH_SAM, items: [message(1, { authorIs: 'guest' })], members: [SAM] }

  it('R6: the head, the author and the member list say so to a member', async () => {
    const { user } = show(inChannel)
    expect(await screen.findByRole('button', { name: /^1 guest/ })).toBeVisible()
    expect(within(await messages()).getByText('Guest')).toBeVisible()
    const dialog = await openMembers(user)
    const row = (await dialog.findByText('Sam Other')).closest('li') as HTMLElement
    expect(within(row).getByText('Guest')).toBeVisible()
  })

  it('R6: a guest reads the same words and their own badge', async () => {
    show({
      role: 'guest',
      props: { ...PRIVATE, guestIds: [IDS.user] },
      items: [message(1), mine(2, { authorIs: 'guest' })],
    })
    expect(await screen.findByText('1 guest')).toBeVisible()
    // They have no list of members for it to open.
    expect(screen.queryByRole('button', { name: /^1 guest/ })).toBeNull()
    const list = await messages()
    expect(within(list).getAllByText('Guest')).toHaveLength(1)
  })

  it('R6: a channel with no guest says nothing', async () => {
    show({ props: PRIVATE, items: [message(1)] })
    await messages()
    expect(screen.queryByText(/\d guests?/)).toBeNull()
    expect(screen.queryByText('Guest')).toBeNull()
  })

  it.each([
    ['private', true],
    ['public', true],
    ['public', false],
  ] as const)(
    'R4: the head of a %s channel says how many, joined: %s, and opens who',
    async (kind, isMember) => {
      const guestIds = [SAM.id, uuid(900_021)]
      const { user } = show({ props: { kind, name: 'deals', isMember, guestIds }, members: [SAM] })
      const label = await screen.findByRole('button', { name: /^2 guests/ })
      expect(label).toHaveAttribute('title', 'People from outside the workspace read this channel')
      await user.click(label)
      const dialog = within(await screen.findByRole('dialog', { name: 'Members' }))
      expect(await dialog.findByText('Guest')).toBeVisible()
    }
  )

  it('R4: the label comes and goes with the guests', async () => {
    let guestIds: string[] | undefined
    const now = () => jsonResponse(channel({ kind: 'public', name: 'deals', guestIds }))
    const { queryClient } = show({ routes: { [`GET ${BASE}`]: now } })
    await messages()
    expect(screen.queryByText(/\d guests?/)).toBeNull()
    guestIds = [SAM.id]
    await act(() => queryClient.invalidateQueries({ queryKey: channelKeys.all }))
    expect(await screen.findByText('1 guest')).toBeVisible()
    guestIds = undefined
    await act(() => queryClient.invalidateQueries({ queryKey: channelKeys.all }))
    await waitFor(() => expect(screen.queryByText('1 guest')).toBeNull())
  })

  it('R6: a direct message badges the guest by name, in the head and the list', async () => {
    const ana = { id: uuid(900_020), name: 'Ana Team', email: '', avatarUrl: null }
    show({ props: { kind: 'dm', name: null, people: [SAM, ana], guestIds: [SAM.id] } })
    const heading = await screen.findByRole('heading', { level: 1 })
    expect(heading).toHaveTextContent('Sam Other Guest, Ana Team')
    expect(screen.getByText('Includes guests')).toBeVisible()
    const list = screen.getByRole('group', { name: 'Your conversations' })
    expect(within(list).getByRole('link', { name: /Sam Other.*Guest/ })).toBeVisible()
  })
})

describe('what a guest is not offered', () => {
  const asGuest = { role: 'guest' as const, props: { ...PRIVATE, guestIds: [IDS.user] } }

  it('R5: no settings, members, decisions, inviting or asking Echo', async () => {
    const { sent } = show({ ...asGuest, items: [message(1)], members: [SAM] })
    await messages()
    expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Browse channels' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Create channel' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ask Echo about this' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^(Members|Decisions)$/ })).toBeNull()
    expect(sent('GET', `${BASE}/guests`)).toHaveLength(0)
  })

  it('R5: "@echo" is not suggested, and posts as an ordinary message that says so', async () => {
    const { user, sent } = show({
      ...asGuest,
      routes: {
        [`POST ${BASE}/messages`]: (init?: RequestInit) =>
          jsonResponse(mine(5, { body: body(init).body, clientId: body(init).clientId }), 201),
      },
    })
    const box = await screen.findByRole('combobox', { name: 'Message #deals' })
    await user.click(box)
    write(box, '@ec')
    expect(screen.queryByRole('option', { name: /Echo/ })).toBeNull()
    write(box, '@echo what was agreed?')
    expect(screen.getByText(/Guests cannot ask Echo/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe('@echo what was agreed?')
    expect(screen.queryByRole('complementary', { name: 'Thread' })).toBeNull()
  })

  it('R5: a document in a message has no Add to Knowledge base', async () => {
    const file = {
      id: uuid(600),
      name: 'terms.pdf',
      contentType: 'application/pdf',
      sizeBytes: 100,
      width: null,
      height: null,
    }
    show({ ...asGuest, items: [message(1, { files: [file] })] })
    expect(await screen.findByRole('link', { name: /terms\.pdf/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /Add terms\.pdf to Knowledge base/ })).toBeNull()
  })

  it('R3: the profile card of a person shows no address when none is told', async () => {
    const { user } = show({
      ...asGuest,
      items: [message(1)],
      routes: {
        [`GET ${API}/people/${SAM.id}`]: { ...SAM, email: '', role: 'member' },
      },
    })
    await user.click(within(await messages()).getByRole('button', { name: /Sam Other/ }))
    const card = within(await screen.findByRole('complementary', { name: 'Profile' }))
    expect(await card.findByRole('heading', { name: 'Sam Other' })).toBeVisible()
    expect(card.queryByText('Email')).toBeNull()
    expect(card.queryByText('Role')).toBeNull()
  })

  it('R8: a channel taken away is not there, with a way back and none to browse', async () => {
    let gone = false
    const { queryClient } = show({
      ...asGuest,
      items: [message(1)],
      routes: {
        [`GET ${BASE}`]: () =>
          gone
            ? errorResponse(404, 'Not found', 'not_found')
            : channel({ ...PRIVATE, guestIds: [IDS.user] }),
      },
    })
    await messages()
    gone = true
    await queryClient.invalidateQueries({ queryKey: ['messaging:channels'] })
    expect(await screen.findByRole('link', { name: 'Back to your conversations' })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Browse channels' })).toBeNull()
  })

  it('R6: a mention from a guest is badged in Mentions', async () => {
    show({
      route: '/mentions',
      props: WITH_SAM,
      routes: {
        [`GET ${API}/mentions`]: {
          items: [
            {
              channel: place,
              message: message(1, { authorIs: 'guest' }),
              viaChannel: false,
              unread: false,
            },
          ],
          pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          unreadCount: 0,
        },
      },
    })
    const link = await screen.findByRole('link', { name: /message 1/ })
    await waitFor(() => expect(within(link).getByText('Guest')).toBeVisible())
    expect(link).toHaveAttribute('href', expect.stringContaining(CHANNEL))
  })
})
