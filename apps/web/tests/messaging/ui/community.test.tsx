/** Community channels as members and guests see them inside Echo (`@rocketflare/shared/community`). */
import { paged, rulesFor } from '@rocketflare/kit-testkit/integration'
import type { BrowseChannel, Channel } from '@rocketflare/shared/channels/index'
import { MESSAGING_COMMUNITY_ENTITY } from '@rocketflare/shared/community/index'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { takeCommunity } from '@/messaging/ui/community/live'
import { channelKeys } from '@/messaging/ui/query-keys'
import {
  API,
  BASE,
  CHANNEL,
  channel,
  message,
  pressEnter,
  rootWith,
  SAM,
  show,
  typeIn,
  uuid,
} from './harness'

afterEach(() => vi.unstubAllGlobals())

const GUEST = { id: uuid(900_020), name: 'Dev Outside', email: '', avatarUrl: null }
const COMMUNITY: Partial<Channel> = { name: 'rocketflare', community: true }
const PEOPLE = `${BASE}/community/people`
const NOT_ALLOWED = 'A member of this channel has to allow you to send files.'

const settings = (patch = {}) => ({
  slug: 'rocketflare',
  pageUrl: 'https://echo.test/community/rocketflare',
  about: 'Talk to us',
  open: true,
  people: 123,
  maxPeople: 500,
  canEdit: true,
  ...patch,
})

/** The members list of a community channel with one guest, open. */
async function members(filesAllowed: string[] = []) {
  const server = { filesAllowed }
  const view = show({
    props: { ...COMMUNITY, guestIds: [GUEST.id], canRemoveGuests: true },
    members: [SAM, GUEST],
    routes: {
      [`GET ${PEOPLE}`]: () => ({
        filesAllowed: server.filesAllowed,
        removed: [
          {
            userId: uuid(900_021),
            name: 'Gone Person',
            removedByName: 'Sam Other',
            removedAt: new Date(Date.UTC(2026, 0, 5)),
          },
        ],
      }),
      [`PUT ${PEOPLE}/${GUEST.id}/files`]: () => {
        server.filesAllowed = [GUEST.id]
        return new Response(null, { status: 204 })
      },
      [`DELETE ${BASE}/members/${GUEST.id}`]: () => new Response(null, { status: 204 }),
      [`DELETE ${BASE}/community/removed/${uuid(900_021)}`]: () =>
        new Response(null, { status: 204 }),
    },
  })
  await view.user.click(await screen.findByRole('button', { name: 'Members' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Members' }))
  await dialog.findByRole('list', { name: 'Members' })
  return { ...view, dialog }
}

const box = () => screen.findByRole('combobox', { name: 'Message #rocketflare' })
const head = () => screen.findByRole('heading', { level: 1, name: 'rocketflare' })
const file = () => new File(['x'], 'notes.txt', { type: 'text/plain' })

describe('who reaches what', () => {
  it('R2 shows a guest only the sections they have something in', async () => {
    show({ role: 'guest', props: COMMUNITY })
    await head()
    expect(await screen.findByRole('region', { name: 'Community' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Channels' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Direct messages' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Browse channels' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull()
  })

  it('R2 closes the channel to a guest who has been removed', async () => {
    let gone = false
    const view = show({
      role: 'guest',
      props: COMMUNITY,
      routes: {
        [`GET ${API}/channels`]: () => ({
          items: gone ? [] : [channel(COMMUNITY)],
        }),
        [`GET ${BASE}`]: () =>
          gone
            ? Response.json({ error: 'Channel not found', statusCode: 404 }, { status: 404 })
            : channel(COMMUNITY),
      },
    })
    await box()
    gone = true
    await view.queryClient.invalidateQueries({ queryKey: channelKeys.all })
    expect(await screen.findByRole('link', { name: 'Back to your conversations' })).toBeVisible()
    expect(screen.queryByRole('combobox')).toBeNull()
  })
})

describe('Echo', () => {
  it('R3 is not offered to a guest, who is told "@echo" asks nothing', async () => {
    show({ role: 'guest', props: COMMUNITY })
    const field = await box()
    typeIn(field, '@')
    typeIn(field, 'echo hello')
    expect(screen.queryByRole('option', { name: /Echo/ })).toBeNull()
    expect(
      screen.getByText('Guests cannot ask Echo. This will post as an ordinary message.')
    ).toBeInTheDocument()
  })
})

describe('Echo, for members', () => {
  it("R3 is still a member's to ask there, and its Approve card has no Always allow", async () => {
    const asking = message(1, {
      body: '',
      echo: {
        state: 'asking',
        sources: [],
        privateTo: { mine: true, name: 'Ann' },
        ask: { id: 'call-1', question: 'Create a ticket?', details: [] },
      },
    })
    show({
      route: `/channels/${CHANNEL}?thread=${uuid(1)}`,
      props: COMMUNITY,
      items: [rootWith(1)],
      replies: [asking],
    })
    const card = within(await screen.findByRole('region', { name: 'Echo needs your approval' }))
    expect(card.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    expect(card.queryByRole('button', { name: 'Always allow' })).toBeNull()
    typeIn(await box(), '@')
    expect(await screen.findByRole('option', { name: /Echo/ })).toBeInTheDocument()
  })
})

describe('what a guest is told of people', () => {
  const profile = { [`GET ${API}/people/${SAM.id}`]: { ...SAM, email: '', role: 'member' } }
  const open = (routes = {}) =>
    show({
      role: 'guest',
      route: `/channels/${CHANNEL}?profile=${SAM.id}`,
      props: COMMUNITY,
      routes: { ...profile, ...routes },
    })
  const card = () => screen.findByRole('complementary', { name: 'Profile' })

  it('R11 is a picture, a name, Report and Block, with no address, role, presence or Message', async () => {
    open()
    const panel = within(await card())
    expect(await panel.findByRole('heading', { name: SAM.name })).toBeInTheDocument()
    expect(panel.getByRole('button', { name: 'Report' })).toBeInTheDocument()
    expect(await panel.findByRole('button', { name: /^Block/ })).toBeInTheDocument()
    for (const words of ['Email', 'Role', 'Away', 'Active'])
      expect(panel.queryByText(words)).toBeNull()
    expect(panel.queryByRole('link')).toBeNull()
  })

  it('R11 keeps Message where they share a private channel', async () => {
    const private_ = channel({ id: uuid(3), kind: 'private', name: 'project' })
    open({
      [`GET ${API}/channels`]: { items: [channel(COMMUNITY), private_] },
      [`GET ${API}/channels/${uuid(3)}/members`]: { items: [{ ...SAM, isCreator: true }] },
    })
    const panel = within(await card())
    expect(await panel.findByRole('link', { name: 'Message' })).toBeInTheDocument()
    expect(panel.getByText('Away')).toBeInTheDocument()
    expect(panel.queryByText('Role')).toBeNull()
  })
})

describe('removing someone', () => {
  it('R6 marks the workspace’s own people Team and guests Guest, one gone from the channel too', async () => {
    show({
      props: COMMUNITY,
      items: [
        message(1, { body: 'from us', authorIs: 'team' }),
        message(2, {
          author: { id: GUEST.id, name: GUEST.name, avatarUrl: null },
          body: 'from outside',
          authorIs: 'guest',
        }),
      ],
    })
    await screen.findByText('from outside')
    expect(screen.getAllByText('Team')).toHaveLength(1)
    expect(screen.getAllByText('Guest')).toHaveLength(1)
  })

  it('R4 lets a member remove a guest, saying they cannot come back unless let in', async () => {
    const { user, dialog, sent } = await members()
    expect(dialog.queryByRole('button', { name: `Remove ${SAM.name}` })).toBeNull()
    expect(dialog.queryByRole('button', { name: 'Invite someone from outside' })).toBeNull()
    await user.click(dialog.getByRole('button', { name: `Remove ${GUEST.name}` }))
    expect(
      await screen.findByText(/cannot come back until someone here lets them in/)
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(sent('DELETE', `${BASE}/members/${GUEST.id}`)).toHaveLength(1))
  })

  it('R4 lists who was removed, by whom and when, and lets them back in', async () => {
    const { user, dialog, sent } = await members()
    await user.click(await dialog.findByRole('button', { name: 'Removed (1)' }))
    const removed = within(await screen.findByRole('list', { name: 'Removed' }))
    expect(removed.getByText(/Removed by Sam Other/)).toHaveTextContent(/5.*Jan|Jan.*5/)
    await user.click(removed.getByRole('button', { name: 'Let Gone Person back in' }))
    await waitFor(() =>
      expect(sent('DELETE', `${BASE}/community/removed/${uuid(900_021)}`)).toHaveLength(1)
    )
  })

  it('R4 offers a guest neither Members nor Decisions, by a link either', async () => {
    const { sent } = show({
      role: 'guest',
      route: `/channels/${CHANNEL}?decisions=`,
      props: COMMUNITY,
    })
    await box()
    expect(screen.queryByRole('button', { name: /^(Members|Decisions)$/ })).toBeNull()
    expect(screen.queryByRole('complementary', { name: 'Decisions' })).toBeNull()
    expect(sent('GET', PEOPLE)).toHaveLength(0)
  })
})

describe('files', () => {
  it('R5 lets a member allow a guest to send files', async () => {
    const { user, dialog, sent } = await members()
    const allow = dialog.getByRole('button', { name: `Allow files for ${GUEST.name}` })
    await waitFor(() => expect(allow).toBeEnabled())
    await user.click(allow)
    expect(
      await dialog.findByRole('button', { name: `Stop files for ${GUEST.name}` })
    ).toBeInTheDocument()
    expect(dialog.getByText('Can send files')).toBeInTheDocument()
    const [, init] = sent('PUT', `${PEOPLE}/${GUEST.id}/files`)[0] ?? []
    expect(JSON.parse(String(init?.body))).toEqual({ allowed: true })
  })

  it('R5 draws no attach button, and says why a pasted or dropped file is not taken', async () => {
    const { user } = show({ role: 'guest', props: { ...COMMUNITY, mayUpload: false } })
    const field = await box()
    expect(screen.queryByRole('button', { name: 'Attach files' })).toBeNull()
    fireEvent.paste(field, { clipboardData: { files: [file()], getData: () => '' } })
    expect(await screen.findByRole('alert')).toHaveTextContent(NOT_ALLOWED)
    await user.click(field)
    const transfer = { types: ['Files'], files: [file()], dropEffect: 'none' }
    fireEvent.dragEnter(field, { dataTransfer: transfer })
    expect(screen.getAllByText(NOT_ALLOWED).length).toBeGreaterThan(1)
    fireEvent.drop(field, { dataTransfer: transfer })
    expect(screen.queryByRole('list', { name: 'Files to send' })).toBeNull()
  })

  it('R5 shows the attach button once allowed, without a reload', async () => {
    let mayUpload = false
    const now = () => channel({ ...COMMUNITY, mayUpload })
    const view = show({
      role: 'guest',
      props: COMMUNITY,
      routes: {
        [`GET ${API}/channels`]: () => ({ items: [now()] }),
        [`GET ${BASE}`]: now,
      },
    })
    await box()
    expect(screen.queryByRole('button', { name: 'Attach files' })).toBeNull()
    mayUpload = true
    takeCommunity(
      { type: 'entity.changed', payload: { entity: MESSAGING_COMMUNITY_ENTITY } },
      { queryClient: view.queryClient }
    )
    expect(await screen.findByRole('button', { name: 'Attach files' })).toBeInTheDocument()
  })

  it.each([
    [403, 'community_files_not_allowed', NOT_ALLOWED],
    [429, 'rate_limited', 'You are sending too fast. Wait a moment.'],
  ])('R5 says beside the message why a send was refused (%i)', async (status, code, words) => {
    show({
      role: 'guest',
      props: COMMUNITY,
      routes: {
        [`POST ${BASE}/messages`]: () =>
          Response.json({ error: words, statusCode: status, code }, { status }),
      },
    })
    const field = await box()
    typeIn(field, 'hello')
    pressEnter(field)
    expect(await screen.findByText(words)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})

describe('to members', () => {
  const joinable = (patch: Partial<BrowseChannel>): BrowseChannel => ({
    id: CHANNEL,
    name: 'general',
    memberCount: 2,
    isMember: false,
    ...patch,
  })

  it('R9 browses community channels under their own heading, searched and paged with the rest', async () => {
    const { user, fetchMock } = show({
      route: '/channels?view=browse',
      routes: {
        [`GET ${API}/channels/browse`]: paged([
          joinable({}),
          joinable({ id: uuid(2), name: 'rocketflare', community: true }),
        ]),
        [`POST ${API}/channels/${uuid(2)}/join`]: channel({ id: uuid(2), ...COMMUNITY }),
      },
    })
    const theirs = within(await screen.findByRole('region', { name: 'Community channels' }))
    expect(theirs.getByRole('link', { name: 'rocketflare' })).toBeInTheDocument()
    expect(theirs.queryByRole('link', { name: 'general' })).toBeNull()
    const ours = within(screen.getByRole('region', { name: 'Workspace channels' }))
    expect(ours.getByRole('link', { name: 'general' })).toBeInTheDocument()
    await user.type(screen.getByRole('searchbox', { name: 'Search channels' }), 'rock')
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('q=rock'))).toBe(true)
    )
    await user.click(await screen.findByRole('button', { name: 'Join rocketflare' }))
  })

  it('R9 says Community at the head, with a # and nothing said of internal public channels', async () => {
    const { fetchMock } = show({ props: COMMUNITY })
    await head()
    expect(screen.getByTitle('People outside the workspace read this channel')).toHaveTextContent(
      'Community'
    )
    expect(screen.getAllByRole('img', { name: 'Community channel' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('img', { name: 'Private channel' })).toBeNull()
    await box()
    for (const path of ['chat-facts', 'suggested'])
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes(path))).toBe(false)
  })

  it('R9 is read before joining, and joined as a public channel is', async () => {
    const { user, sent } = show({
      props: { ...COMMUNITY, isMember: false },
      routes: { [`POST ${BASE}/join`]: channel(COMMUNITY) },
    })
    await user.click(await screen.findByRole('button', { name: 'Join channel' }))
    await waitFor(() => expect(sent('POST', `${BASE}/join`)).toHaveLength(1))
  })

  it('R9 offers a member no way to make one', async () => {
    show({ route: '/channels?view=new', session: { permissions: rulesFor('member') } })
    await screen.findByRole('radio', { name: 'Private' })
    expect(screen.queryByRole('radio', { name: 'Community' })).toBeNull()
  })

  it('R9 shows an owner the address, and says which of address and name is taken', async () => {
    let code = 'community_address_taken'
    const { user, sent } = show({
      route: '/channels?view=new',
      role: 'owner',
      session: { permissions: rulesFor('owner') },
      routes: {
        [`POST ${API}/channels`]: () =>
          Response.json({ error: 'Taken', statusCode: 409, code }, { status: 409 }),
      },
    })
    await user.type(await screen.findByRole('textbox', { name: 'Name' }), 'Deep Café')
    await user.click(screen.getByRole('radio', { name: 'Community' }))
    const address = screen.getByRole('textbox', { name: 'Page address' })
    expect(address).toHaveValue('deep-cafe')
    expect(screen.getByText(/You cannot change this later/)).toBeInTheDocument()
    expect(screen.getByText(/Anyone on the internet can join from/)).toBeInTheDocument()
    await user.clear(address)
    await user.type(address, 'a b')
    await user.click(screen.getByRole('button', { name: 'Create channel' }))
    expect(screen.getByText('Use letters, numbers and single hyphens')).toBeInTheDocument()
    await user.clear(address)
    await user.type(address, 'deep')
    await user.click(screen.getByRole('button', { name: 'Create channel' }))
    expect(await screen.findByText(/Another page has that address/)).toBeInTheDocument()
    const [, init] = sent('POST', `${API}/channels`)[0] ?? []
    expect(JSON.parse(String(init?.body))).toMatchObject({
      kind: 'public',
      community: { slug: 'deep', about: '' },
    })
    code = 'channel_name_taken'
    await user.type(address, 'er')
    await user.click(screen.getByRole('button', { name: 'Create channel' }))
    expect(await screen.findByText('A public channel already has that name')).toBeInTheDocument()
  })

  const onSettings = (patch = {}) => {
    let held = settings(patch)
    return show({
      route: `/channels/${CHANNEL}/settings`,
      props: COMMUNITY,
      routes: {
        [`GET ${BASE}/settings`]: {
          id: CHANNEL,
          name: 'rocketflare',
          kind: 'private',
          echoContext: '',
          pictureUrl: null,
          isStarting: false,
          canEdit: true,
          canChangePicture: true,
          canSetStarting: false,
        },
        [`GET ${BASE}/community`]: () => held,
        [`PATCH ${BASE}/community`]: (init?: RequestInit) => {
          held = { ...held, ...JSON.parse(String(init?.body)) }
          return held
        },
      },
    })
  }

  it('R9 has the page in the channel settings: description, open, address and how full it is', async () => {
    const { user, sent } = onSettings()
    const page = within(await screen.findByRole('region', { name: 'Community page' }))
    expect(await page.findByText('123 of 500 people')).toBeInTheDocument()
    expect(page.getByText('https://echo.test/community/rocketflare')).toBeInTheDocument()
    expect(page.getByRole('link', { name: 'Open' })).toHaveAttribute('target', '_blank')
    expect(page.getByText('10 of 300 characters')).toBeInTheDocument()
    expect(screen.queryByText('Starting channel')).toBeNull()
    await user.click(page.getByRole('button', { name: 'Copy' }))
    expect(await page.findByText('Copied.')).toBeInTheDocument()
    await user.click(page.getByRole('checkbox', { name: /Open to new people/ }))
    await user.click(page.getByRole('button', { name: 'Save page' }))
    expect(await page.findByText('Saved.')).toBeInTheDocument()
    const [, init] = sent('PATCH', `${BASE}/community`)[0] ?? []
    expect(JSON.parse(String(init?.body))).toEqual({ open: false })
  })

  it('R9 is read-only there for who may not change it', async () => {
    onSettings({ canEdit: false })
    const page = within(await screen.findByRole('region', { name: 'Community page' }))
    expect(await page.findByRole('textbox', { name: 'Description on the page' })).toHaveAttribute(
      'readonly'
    )
    expect(page.getByRole('checkbox', { name: /Open to new people/ })).toBeDisabled()
    expect(page.queryByRole('button', { name: 'Save page' })).toBeNull()
  })
})
