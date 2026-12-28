/** The dot, the status beside a name, and setting one's own. */
import {
  makeSession,
  makeTenant,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import {
  ACTIVE_AGAIN_MS,
  ACTIVE_MS,
  MESSAGING_PRESENCE_ENTITY,
  type PersonPresence,
} from '@rocketflare/shared/presence/index'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { endOf } from '@/messaging/ui/presence/ends'
import { Me } from '@/messaging/ui/presence/Me'
import { PresenceKeeper } from '@/messaging/ui/presence/PresenceKeeper'
import { takePresence } from '@/messaging/ui/presence/usePresence'
import { API, message, SAM, show } from './harness'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const sam = (patch: Partial<PersonPresence> = {}): PersonPresence => ({
  userId: SAM.id,
  activeFor: ACTIVE_MS,
  status: { emoji: '🍕', text: 'At lunch', until: null },
  ...patch,
})
const presence = (items: PersonPresence[], mine: object = {}) => ({
  [`GET ${API}/presence`]: { mine: { hidden: false, status: null, ...mine }, items },
})
const dm = { kind: 'dm' as const, name: null, people: [SAM] }

describe('others', () => {
  it('a direct message says who is active and their status, and hears a change', async () => {
    const { queryClient } = show({ props: dm, items: [message(1)], routes: presence([sam()]) })
    const list = screen.getByRole('group', { name: 'Your conversations' })
    expect(await within(list).findByRole('img', { name: 'Active' })).toBeInTheDocument()
    expect(within(list).getByRole('img', { name: 'Status: At lunch' })).toHaveTextContent('🍕')
    expect(screen.getByRole('banner')).toHaveTextContent('Active🍕 At lunch')

    const hear = (payload: object) =>
      act(async () =>
        takePresence(
          { type: 'entity.changed', payload: { entity: MESSAGING_PRESENCE_ENTITY, ...payload } },
          { queryClient }
        )
      )
    await hear({ person: sam({ activeFor: 0, status: null }) })
    expect(await within(list).findByRole('img', { name: 'Away' })).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /^Status/ })).not.toBeInTheDocument()
  })

  it('someone blocked has no status here', async () => {
    show({
      props: dm,
      routes: { ...presence([sam()]), [`GET ${API}/blocks`]: { items: [SAM] } },
    })
    expect(await screen.findByRole('img', { name: 'Active' })).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /^Status/ })).not.toBeInTheDocument()
  })

  it('a status stands beside the name on a message', async () => {
    show({ items: [message(1)], routes: presence([sam()]) })
    const rows = await screen.findByRole('list', { name: 'Messages' })
    expect(await within(rows).findByRole('img', { name: 'Status: At lunch' })).toBeInTheDocument()
  })
})

function mount(mine: object = {}, items: PersonPresence[] = []) {
  const fetchMock = stubFetch({
    ...presence(items, mine),
    [`GET ${API}/blocks`]: { items: [] },
    [`POST ${API}/presence/active`]: () => new Response(null, { status: 204 }),
    [`PUT ${API}/presence/status`]: { hidden: false, status: null },
    [`PUT ${API}/presence/hidden`]: { hidden: true, status: null },
  })
  const view = renderWithProviders(
    <>
      <PresenceKeeper />
      <Me />
    </>,
    { session: makeSession({ tenant: makeTenant({ role: 'member' }) }) }
  )
  const sent = (path: string) =>
    fetchMock.mock.calls
      .filter(([url]) => new URL(String(url), 'http://x').pathname === `${API}/presence/${path}`)
      .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : null))
  return { ...view, sent, user: userEvent.setup() }
}

describe('one’s own', () => {
  it('a page in use says so, seldom; one left alone does not', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { sent } = mount()
    await waitFor(() => expect(sent('active')).toHaveLength(1))
    fireEvent.keyDown(window)
    expect(sent('active')).toHaveLength(1)
    await act(async () => void (await vi.advanceTimersByTimeAsync(ACTIVE_AGAIN_MS * 3)))
    expect(sent('active')).toHaveLength(1)
    fireEvent.pointerMove(window)
    expect(sent('active')).toHaveLength(2)
  })

  it('says nothing for someone who appears offline', async () => {
    const { sent } = mount({ hidden: true })
    expect(await screen.findByText('Appearing offline')).toBeInTheDocument()
    fireEvent.keyDown(window)
    expect(sent('active')).toEqual([])
  })

  it('what ends is taken out in time, with no request', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const until = new Date(Date.now() + 60_000)
    mount({ status: { emoji: '🍕', text: 'At lunch', until } })
    expect(await screen.findByText('🍕 At lunch')).toBeInTheDocument()
    await act(async () => void (await vi.advanceTimersByTimeAsync(61_000)))
    expect(await screen.findByText('Set a status')).toBeInTheDocument()
  })

  it('is chosen from the suggestions or written, and appearing offline is a switch', async () => {
    const { sent, user } = mount()
    await user.click(await screen.findByRole('button', { name: /Set a status/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Your status' })
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Write a status')
    await user.click(within(dialog).getByRole('checkbox', { name: 'Appear offline' }))
    await waitFor(() => expect(sent('hidden')).toEqual([{ hidden: true }]))
    await user.click(within(dialog).getByRole('button', { name: /In a meeting/ }))
    expect(within(dialog).getByLabelText('Clear after')).toHaveValue('1h')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent('status')).toHaveLength(1))
    const { status } = sent('status')[0]
    expect(status).toMatchObject({ emoji: '🗓️', text: 'In a meeting' })
    const ahead = new Date(status.until).getTime() - Date.now()
    expect(ahead).toBeGreaterThan(3_500_000)
    expect(ahead).toBeLessThanOrEqual(3_600_000)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('keeps what was written while an emoji is chosen', async () => {
    const { user } = mount()
    await user.click(await screen.findByRole('button', { name: /Set a status/ }))
    await user.type(await screen.findByLabelText('What are you doing?'), 'Reading')
    await user.click(screen.getByRole('button', { name: 'Choose an emoji' }))
    await user.type(await screen.findByLabelText('Any emoji'), '📚{Enter}')
    expect(await screen.findByLabelText('What are you doing?')).toHaveValue('Reading')
    expect(screen.getByRole('button', { name: /Emoji: 📚/ })).toBeInTheDocument()
  })
})

it('ends today at midnight and this week after Sunday', () => {
  const thursday = new Date(2026, 0, 1, 15)
  expect(endOf('today', '', thursday)).toEqual(new Date(2026, 0, 2))
  expect(endOf('week', '', thursday)).toEqual(new Date(2026, 0, 5))
  expect(endOf('week', '', new Date(2026, 0, 4, 9))).toEqual(new Date(2026, 0, 5))
  expect(endOf('at', '')).toBeUndefined()
})
