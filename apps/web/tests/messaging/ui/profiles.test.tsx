import { errorResponse, IDS, jsonResponse } from '@rocketflare/kit-testkit/integration'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  API,
  CHANNEL,
  channel,
  message,
  messages,
  mine,
  paginated,
  place,
  reply,
  rootWith,
  SAM,
  show,
  thread,
  uuid,
} from './harness'

const ROOT = uuid(1)
const ANA = { id: uuid(900_020), name: 'Ana Ito', email: 'ana@example.test', avatarUrl: null }
const ME = { id: IDS.user, name: 'Me', email: 'me@example.test', avatarUrl: null }
const at = `/channels/${CHANNEL}`
const profiles = {
  [`GET ${API}/people/${SAM.id}`]: { ...SAM, role: 'admin' },
  [`GET ${API}/people/${ANA.id}`]: { ...ANA, role: 'member' },
  [`GET ${API}/people/${ME.id}`]: { ...ME, role: 'member' },
}

const card = () => screen.findByRole('complementary', { name: 'Profile' })
const location = () => screen.getByTestId('location')

beforeEach(() => vi.spyOn(document, 'hasFocus').mockReturnValue(true))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('opening a profile', () => {
  it('R1 a name with its picture is one button, reached by the keyboard, and opens the panel', async () => {
    const { user } = show({ items: [message(1), message(2)], routes: profiles })
    const list = await messages()
    // Two messages in a row share one name.
    const name = within(list).getByRole('button', { name: 'Sam Other' })
    expect(name.querySelector('.person-avatar')).not.toBeNull()
    name.focus()
    await user.keyboard('{Enter}')
    const panel = await card()
    expect(await within(panel).findByRole('heading', { name: 'Sam Other' })).toBeVisible()
    expect(location()).toHaveTextContent(`${at}?profile=${SAM.id}`)
    expect(panel).toHaveFocus()
    // Closed, the focus is back on the name.
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    await waitFor(() => expect(name).toHaveFocus())
  })

  it('R1 a picture opens it too', async () => {
    const { user } = show({ items: [message(1)], routes: profiles })
    const name = within(await messages()).getByRole('button', { name: 'Sam Other' })
    await user.click(name.querySelector('.person-avatar') as Element)
    expect(await card()).toBeVisible()
  })

  it('R1 a mention opens the person; @channel, @echo and someone unknown open nothing', async () => {
    const body = `<@${ANA.id}> <@${ANA.id.replace('20', '21')}> <@channel> <@echo>`
    const { user } = show({ items: [message(1, { body, mentions: [ANA] })], routes: profiles })
    const list = await messages()
    for (const text of ['@someone', '@channel', '@echo'])
      expect(
        within(list)
          .getByText(new RegExp(`^${text}$`, 'i'))
          .closest('button')
      ).toBeNull()
    const chip = within(list).getByRole('button', { name: '@Ana Ito' })
    expect(chip).toHaveAttribute('data-mention', 'other')
    await user.click(chip)
    expect(await within(await card()).findByText(ANA.email)).toBeVisible()
  })

  it('R1 it fills the area where both do not fit, as a thread does, with the way back', async () => {
    const { user } = show({
      route: `${at}?profile=${SAM.id}`,
      items: [message(1)],
      routes: profiles,
    })
    const panel = await card()
    expect(panel).toHaveClass('thread-sheet', 'w-full')
    const column = screen.getByRole('heading', { level: 1 }).closest('header')?.parentElement
    expect(column).toHaveClass('hidden')
    await user.click(within(panel).getByRole('button', { name: 'Back to the conversation' }))
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(column).not.toHaveClass('hidden')
  })

  it('R1 the list of members and the title of a direct message open it', async () => {
    const { user } = show({
      props: { kind: 'dm', name: null, people: [SAM] },
      members: [ANA],
      routes: profiles,
    })
    const title = await screen.findByRole('heading', { level: 1, name: 'Sam Other' })
    await user.click(within(title).getByRole('button'))
    expect(await within(await card()).findByText(SAM.email)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Members' }))
    await user.click(await screen.findByRole('button', { name: 'Ana Ito' }))
    expect(await within(await card()).findByText(ANA.email)).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('R1 Echo opens no profile', async () => {
    show({
      items: [message(1, { author: null, echo: { state: 'answered', sources: [] }, body: 'Hi' })],
    })
    const row = (await within(await messages()).findByText('Assistant')).closest('li')
    expect(
      within(row as HTMLElement)
        .getByText('Echo')
        .closest('button')
    ).toBeNull()
  })

  it('R1 on the Mentions page a name stays part of the link to its message', async () => {
    const said = message(4, { body: `<@${ANA.id}> look`, mentions: [ANA] })
    show({
      route: '/mentions',
      routes: {
        [`GET ${API}/mentions`]: paginated(
          [{ channel: place, viaChannel: false, unread: false, message: said }],
          { unreadCount: 0 }
        ),
      },
    })
    const link = await screen.findByRole('link', { name: /@Ana Ito/ })
    expect(within(link).queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('what a profile shows', () => {
  it('R2 a larger picture, the name, the email and the role', async () => {
    show({ route: `${at}?profile=${SAM.id}`, routes: profiles })
    const panel = await card()
    expect(await within(panel).findByRole('heading', { name: 'Sam Other' })).toBeVisible()
    expect(panel.querySelector('.person-avatar')).toHaveAttribute('data-size', 'lg')
    expect(within(panel).getByRole('link', { name: SAM.email })).toHaveAttribute(
      'href',
      `mailto:${SAM.email}`
    )
    expect(within(panel).getByText('Role').nextSibling).toHaveTextContent('Admin')
  })

  it('R3 Message opens the direct message with them', async () => {
    const dm = channel({ id: uuid(900_002), kind: 'dm', name: null, people: [SAM] })
    const { user, sent } = show({
      route: `${at}?profile=${SAM.id}`,
      routes: {
        ...profiles,
        [`POST ${API}/direct-messages`]: () => jsonResponse(dm, 201),
        [`GET ${API}/channels/${dm.id}`]: dm,
      },
    })
    const panel = await card()
    await user.click(await within(panel).findByRole('link', { name: 'Message' }))
    await waitFor(() => expect(location()).toHaveTextContent(`/channels/${dm.id}`))
    const [asked] = sent('POST', `${API}/direct-messages`)
    expect(JSON.parse(String(asked?.[1]?.body))).toEqual({ userIds: [SAM.id] })
  })

  it('R3 my own has Edit profile instead', async () => {
    const { user } = show({ items: [mine(1)], routes: profiles })
    await user.click(within(await messages()).getByRole('button', { name: 'Me' }))
    const panel = await card()
    expect(await within(panel).findByRole('link', { name: 'Edit profile' })).toHaveAttribute(
      'href',
      '/profile'
    )
    expect(within(panel).queryByRole('link', { name: 'Message' })).not.toBeInTheDocument()
  })

  it('R5 R6 someone the server does not show has no profile, and no name is made up', async () => {
    show({
      route: `${at}?profile=${ANA.id}`,
      routes: { [`GET ${API}/people/${ANA.id}`]: () => errorResponse(404, 'Person not found') },
    })
    const panel = await card()
    expect(await within(panel).findByText('No profile to show')).toBeVisible()
    expect(within(panel).queryByRole('link')).not.toBeInTheDocument()
  })

  it('R6 the messages of someone who left have no name to open', async () => {
    show({ items: [message(1, { author: null })] })
    const left = await within(await messages()).findByText('Someone who left')
    expect(left.closest('button')).toBeNull()
  })

  it('R6 an open profile goes when the person leaves', async () => {
    let left = false
    const { queryClient } = show({
      route: `${at}?profile=${SAM.id}`,
      routes: {
        [`GET ${API}/people/${SAM.id}`]: () =>
          left ? errorResponse(404, 'Person not found') : { ...SAM, role: 'member' },
      },
    })
    const panel = await card()
    await within(panel).findByText(SAM.email)
    left = true
    const { channelKeys } = await import('@/messaging/ui/query-keys')
    await queryClient.invalidateQueries({ queryKey: channelKeys.all })
    expect(await within(panel).findByText('No profile to show')).toBeVisible()
    expect(within(panel).queryByText(SAM.email)).not.toBeInTheDocument()
  })

  it('a failure offers another try', async () => {
    let tries = 0
    const { user } = show({
      route: `${at}?profile=${SAM.id}`,
      routes: {
        [`GET ${API}/people/${SAM.id}`]: () =>
          ++tries === 1 ? errorResponse(500, 'No') : { ...SAM, role: 'member' },
      },
    })
    const panel = await card()
    await user.click(await within(panel).findByRole('button', { name: 'Try again' }))
    expect(await within(panel).findByText(SAM.email)).toBeVisible()
  })
})

describe('a profile over a thread', () => {
  const items = [rootWith(1)]
  const replies = [reply(1)]
  const both = `${at}?thread=${ROOT}&profile=${SAM.id}`

  it('R4 it takes the thread’s place; Back, Esc and the browser’s back button return to the thread', async () => {
    const { user } = show({ route: `${at}?thread=${ROOT}`, items, replies, routes: profiles })
    for (const back of [
      async () =>
        user.click(within(await card()).getByRole('button', { name: 'Back to the thread' })),
      async () => fireEvent.keyDown(document.body, { key: 'Escape' }),
      async () => user.click(screen.getByTestId('browser-back')),
    ]) {
      const open = await thread()
      await within(open).findByText('reply 1')
      const [name] = within(open).getAllByRole('button', { name: 'Sam Other' })
      await user.click(name as HTMLElement)
      await card()
      expect(screen.getAllByRole('complementary')).toHaveLength(1)
      expect(location()).toHaveTextContent(both)
      await back()
      expect(await within(await thread()).findByText('reply 1')).toBeVisible()
      expect(location().textContent).toBe(`${at}?thread=${ROOT}`)
    }
  })

  it('R4 a shared link or a reload opens the profile, with the thread behind it', async () => {
    const { user } = show({ route: both, items, replies, routes: profiles })
    expect(await within(await card()).findByText(SAM.email)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Back to the thread' }))
    expect(await within(await thread()).findByText('reply 1')).toBeVisible()
  })

  it('R4 the cross closes the thread too', async () => {
    const { user } = show({ route: both, items, replies, routes: profiles })
    await user.click(within(await card()).getByRole('button', { name: 'Close profile' }))
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(location().textContent).toBe(at)
  })

  it('R4 opening a thread puts the profile away', async () => {
    const { user } = show({ route: `${at}?profile=${SAM.id}`, items, replies, routes: profiles })
    await card()
    await user.click(await screen.findByRole('button', { name: /1 reply/ }))
    expect(await within(await thread()).findByText('reply 1')).toBeVisible()
    expect(location().textContent).toBe(`${at}?thread=${ROOT}`)
  })
})
