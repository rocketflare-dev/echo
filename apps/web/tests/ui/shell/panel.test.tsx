/** Echo's navigation panel, in the slot the kit's `Layout` has for it (the edit to that file). */
import {
  makeSession,
  makeTenant,
  makeUser,
  renderWithProviders,
  rulesFor,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import Layout from '@rocketflare/kit-ui/components/shell/Layout'
import type { Channel } from '@rocketflare/shared/channels/index'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { channelKeys } from '@/messaging/ui/query-keys'
import { EchoPanel } from '@/ui/shell/EchoPanel'
import { channel, SAM, uuid } from '../../messaging/ui/harness'

const named = (n: number, name: string, patch: Partial<Channel> = {}) =>
  channel({ id: uuid(n), name, ...patch })
const dm = (n: number, name: string, patch: Partial<Channel> = {}) =>
  channel({
    id: uuid(n),
    kind: 'dm',
    name: null,
    people: [{ ...SAM, id: uuid(n), name }],
    ...patch,
  })

const LIST = [
  named(1, 'alpha'),
  named(2, 'beta'),
  named(3, 'gamma', { unread: true }),
  dm(4, 'Ana'),
  dm(5, 'Ben', { unread: true, unreadMentions: 2 }),
]

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{pathname + search}</output>
}

function show({
  role = 'owner' as 'owner' | 'member',
  route = '/home',
  admin = false,
  domains = undefined as string[] | undefined,
} = {}) {
  const server = { items: LIST }
  stubFetch({
    '/api/health': { status: 'ok', version: '1.2.3', env: 'production' },
    '/api/messaging/channels': () => ({ items: server.items }),
    '/api/messaging/mentions/unread': { unreadCount: 3 },
    '/api/messaging/presence': { mine: { hidden: false, status: null }, items: [] },
  })
  const view = renderWithProviders(
    <Layout workspace navPanel={drawer => <EchoPanel drawer={drawer} footer="Acme" />}>
      <Link to="/elsewhere">Elsewhere</Link>
      <input aria-label="Message" />
      <Where />
    </Layout>,
    {
      route,
      session: makeSession({
        ...(domains && { domains }),
        user: makeUser({ isGlobalAdmin: admin }),
        tenant: makeTenant({ role }),
        permissions: rulesFor(role, admin),
      }),
    }
  )
  const update = (items: Channel[]) => {
    server.items = items
    return act(() => view.queryClient.invalidateQueries({ queryKey: channelKeys.all }))
  }
  return { ...view, update, user: userEvent.setup() }
}

const nav = () => within(screen.getByRole('navigation', { name: 'Main' }))
const section = async (name: string) => within(await screen.findByRole('region', { name }))
/** The conversations of a section, by the name each starts with. */
const order = async (name: string) =>
  (await section(name))
    .getAllByRole('listitem')
    .map(row => /alpha|beta|gamma|delta|Ana|Ben/.exec(row.textContent ?? '')?.[0])
const conversations = () => screen.getByRole('group', { name: 'Your conversations' })

const width = window.innerWidth
beforeEach(() => {
  window.innerWidth = 1440
})
afterEach(() => {
  window.innerWidth = width
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('one panel', () => {
  it('keeps the hidden words of its rows inside its own scrolling list, so the page never scrolls', async () => {
    show()
    await section('Channels')
    // No layout here: `sr-only` is `absolute`, so the list that scrolls has to be what it is placed in.
    expect(screen.getByRole('navigation', { name: 'Main' })).toHaveClass(
      'relative',
      'overflow-y-auto'
    )
  })

  it('R1 holds every place by name, in order, with its unread count', async () => {
    show()
    await section('Channels')
    expect(await screen.findByRole('link', { name: /^Mentions ?3 unread$/ })).toBeInTheDocument()
    const names = nav()
      .getAllByRole('link')
      .map(link => link.getAttribute('aria-label') ?? link.textContent)
    expect(names).toEqual([
      'Home',
      'Mentions3 unread',
      'Ask Echo',
      'Knowledge',
      'Browse channels',
      'Create channel',
      expect.stringContaining('gamma'),
      expect.stringContaining('alpha'),
      expect.stringContaining('beta'),
      'New direct message',
      expect.stringContaining('Ben2 unread mentions'),
      expect.stringContaining('Ana'),
      'Settings',
      'Activity',
    ])
    // The kit's rail is not there beside it.
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /(Collapse|Expand) navigation/ })).toBeNull()
  })

  it('R1 shows a member Settings, for the emoji, and not Activity, and marks the open page', async () => {
    show({ role: 'member', route: '/mentions' })
    await section('Channels')
    expect(nav().getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
    expect(nav().queryByRole('link', { name: 'Activity' })).toBeNull()
    expect(nav().getByRole('link', { current: 'page' })).toHaveTextContent('Mentions')
  })

  it('R1: has Knowledge, for a member too', async () => {
    show({ role: 'member' })
    await section('Channels')
    expect(nav().getByRole('link', { name: 'Knowledge' })).toHaveAttribute('href', '/documents')
  })

  it("R2 names none of the kit's Agents and Search, even to an owner", async () => {
    show({ admin: true })
    await section('Channels')
    expect(nav().getByRole('link', { name: 'Admin' })).toBeInTheDocument()
    for (const path of ['/agents', '/search'])
      expect(document.querySelector(`nav a[href="${path}"]`)).toBeNull()
  })
})

describe('Ask Echo', () => {
  const ECHO = channel({ id: uuid(9), kind: 'dm', name: null, withEcho: true, unread: false })

  it('R15 is one row that opens the conversation, marked while it is open', async () => {
    const { queryClient } = show({ route: `/channels/${ECHO.id}` })
    await section('Channels')
    const row = nav().getByRole('link', { name: 'Ask Echo' })
    expect(row).toHaveAttribute('href', '/ask-echo')
    expect(row).not.toHaveAttribute('aria-current')
    // The open conversation's page holds its channel; the panel reads it from there.
    act(() => {
      queryClient.setQueryData(channelKeys.detail(ECHO.id), ECHO)
    })
    await waitFor(() => expect(row).toHaveAttribute('aria-current', 'page'))
  })

  it('R9 the row goes while Ask Echo is off', async () => {
    show({ domains: ['messaging'] })
    await section('Channels')
    expect(nav().queryByRole('link', { name: 'Ask Echo' })).not.toBeInTheDocument()
  })
})

describe('on a phone', () => {
  const menu = () => screen.getByRole('button', { name: /^(Open|Close) navigation$/ })
  beforeEach(() => {
    window.innerWidth = 390
  })

  it('R5 the menu button opens the same panel, and choosing closes it', async () => {
    const { user } = show({ route: '/channels' })
    await section('Channels')
    await user.click(menu())
    expect(menu()).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('app-drawer-side')).toContainElement(conversations())
    await user.click(screen.getByRole('link', { name: /alpha/ }))
    expect(screen.getByTestId('where')).toHaveTextContent(`/channels/${uuid(1)}`)
    expect(menu()).toHaveAttribute('aria-expanded', 'false')
  })

  it('R5 a choice that keeps the path closes it too', async () => {
    const { user } = show({ route: '/channels' })
    await section('Channels')
    await user.click(menu())
    await user.click(screen.getByRole('link', { name: 'Create channel' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/channels?view=new')
    expect(menu()).toHaveAttribute('aria-expanded', 'false')
  })

  it('R5 it takes the focus, and Esc closes it and gives the focus back', async () => {
    const { user } = show()
    await section('Channels')
    await user.click(menu())
    expect(document.querySelector('.echo-panel')).toHaveFocus()
    await user.keyboard('{Tab}{Escape}')
    expect(menu()).toHaveAttribute('aria-expanded', 'false')
    expect(menu()).toHaveFocus()
  })

  it('R11 nothing moves while the drawer is open', async () => {
    const { user, update } = show()
    expect(await order('Channels')).toEqual(['gamma', 'alpha', 'beta'])
    await user.click(menu())
    await update(LIST.map(c => (c.name === 'beta' ? { ...c, unread: true } : c)))
    await waitFor(() => expect(screen.getByRole('link', { name: /beta.*unread/ })).toBeVisible())
    expect(await order('Channels')).toEqual(['gamma', 'alpha', 'beta'])
    await user.click(menu())
    expect(await order('Channels')).toEqual(['beta', 'gamma', 'alpha'])
  })
})

describe('the width', () => {
  const edge = () => screen.getByRole('separator', { name: 'Resize the navigation' })
  const now = () => Number(edge().getAttribute('aria-valuenow'))
  const drawn = () => edge().parentElement?.style.getPropertyValue('--panel-width')

  it('R9 the edge drags, and the width is remembered on this computer', async () => {
    Element.prototype.setPointerCapture ??= () => {}
    const { unmount } = show()
    expect(now()).toBe(264)
    fireEvent.pointerDown(edge(), { button: 0, clientX: 264, pointerId: 1 })
    fireEvent.pointerMove(edge(), { clientX: 344, pointerId: 1 })
    expect(drawn()).toBe('344px')
    fireEvent.lostPointerCapture(edge(), { pointerId: 1 })
    expect(now()).toBe(344)
    unmount()
    show()
    expect(now()).toBe(344)
    expect(drawn()).toBe('344px')
  })

  it('R9 the arrow keys move it within its limits, and a double click puts it back', async () => {
    const { user } = show()
    act(() => edge().focus())
    await user.keyboard('{ArrowRight}')
    expect(now()).toBe(288)
    await user.keyboard('{Home}{ArrowLeft}')
    expect(now()).toBe(220)
    await user.keyboard('{End}{ArrowRight}')
    expect(now()).toBe(480)
    fireEvent.doubleClick(edge())
    expect(now()).toBe(264)
  })

  it('R9 it leaves the page the 700px that messages and a thread need', () => {
    window.innerWidth = 1024
    show()
    expect(edge()).toHaveAttribute('aria-valuemax', '324')
  })
})

describe('folding', () => {
  it('R10 each section folds by itself, says what is unread in it, and stays folded', async () => {
    const { user, unmount } = show()
    const fold = await screen.findByRole('button', { name: 'Channels' })
    expect(fold).toHaveAttribute('aria-expanded', 'true')
    act(() => fold.focus())
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('link', { name: /alpha/ })).toBeNull()
    expect(screen.getByRole('link', { name: /Ana/ })).toBeVisible()
    unmount()

    show()
    const again = await screen.findByRole('button', { name: /^Channels ?1 unread$/ })
    expect(again).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: /alpha/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Direct messages' })).toHaveAttribute(
      'aria-expanded',
      'true'
    )
  })

  it('R10 it folds where storage is blocked', async () => {
    // Echo's keys: the kit's theme switch does not survive this.
    const blocked = (key: string) => {
      if (key.startsWith('echo.')) throw new Error('blocked')
      return null
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    const { user } = show()
    await user.click(await screen.findByRole('button', { name: 'Channels' }))
    expect(screen.queryByRole('link', { name: /alpha/ })).toBeNull()
  })
})

describe('community channels', () => {
  const WITH = [
    ...LIST,
    named(7, 'delta', { community: true }),
    named(8, 'epsilon', { community: true, unread: true }),
  ]
  const names = async (name: string) =>
    (await section(name))
      .getAllByRole('listitem')
      .map(row => /alpha|beta|gamma|delta|epsilon|Ana|Ben/.exec(row.textContent ?? '')?.[0])

  it('R9 are a section of their own between Channels and Direct messages, unread first', async () => {
    const { update } = show()
    await section('Channels')
    expect(screen.queryByRole('region', { name: 'Community' })).toBeNull()
    await update(WITH)
    expect(await names('Community')).toEqual(['epsilon', 'delta'])
    expect(await names('Channels')).toEqual(['gamma', 'alpha', 'beta'])
    expect(
      within(conversations())
        .getAllByRole('region')
        .map(one => one.getAttribute('aria-label'))
    ).toEqual(['Channels', 'Community', 'Direct messages'])
  })

  it('R9 fold from the keyboard, say what is unread folded away, and stay folded', async () => {
    const first = show()
    await section('Channels')
    await first.update(WITH)
    const fold = await screen.findByRole('button', { name: 'Community' })
    act(() => fold.focus())
    await first.user.keyboard('{Enter}')
    expect(screen.queryByRole('link', { name: /delta/ })).toBeNull()
    expect(screen.getByRole('button', { name: /^Community ?1 unread$/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    )
    first.unmount()
    const again = show()
    await section('Channels')
    await again.update(WITH)
    expect(await screen.findByRole('button', { name: /^Community/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    )
  })
})

describe('unread first', () => {
  const betaUnread = LIST.map(c => (c.name === 'beta' ? { ...c, unread: true } : c))

  it('R11 a conversation moves to the top of its own section when something arrives', async () => {
    const { update } = show()
    expect(await order('Channels')).toEqual(['gamma', 'alpha', 'beta'])
    expect(await order('Direct messages')).toEqual(['Ben', 'Ana'])
    await update(betaUnread)
    await waitFor(async () => expect(await order('Channels')).toEqual(['beta', 'gamma', 'alpha']))
    expect(await order('Direct messages')).toEqual(['Ben', 'Ana'])
  })

  it('R11 no row moves under the pointer; leaving, or typing elsewhere, lets them', async () => {
    const { update, user } = show()
    await section('Channels')
    fireEvent.pointerMove(conversations())
    await update([...betaUnread, named(6, 'delta', { unread: true })])
    await waitFor(async () =>
      expect(await order('Channels')).toEqual(['gamma', 'alpha', 'beta', 'delta'])
    )
    fireEvent.pointerLeave(conversations())
    expect(await order('Channels')).toEqual(['beta', 'delta', 'gamma', 'alpha'])

    fireEvent.pointerMove(conversations())
    await update(LIST)
    expect(await order('Channels')).toEqual(['beta', 'gamma', 'alpha'])
    act(() => screen.getByRole('textbox', { name: 'Message' }).focus())
    await user.keyboard('h')
    expect(await order('Channels')).toEqual(['gamma', 'alpha', 'beta'])
  })

  it('R11 the open conversation keeps its place once read, until another is opened', async () => {
    const { update, user } = show({ route: `/channels/${uuid(3)}` })
    expect(await order('Channels')).toEqual(['gamma', 'alpha', 'beta'])
    await update(LIST.map(c => ({ ...c, unread: false, unreadMentions: 0 })))
    await waitFor(() => expect(screen.queryByRole('link', { name: /gamma.*unread/ })).toBeNull())
    expect(await order('Channels')).toEqual(['gamma', 'alpha', 'beta'])
    await user.click(screen.getByRole('link', { name: 'Elsewhere' }))
    expect(await order('Channels')).toEqual(['alpha', 'beta', 'gamma'])
  })
})
