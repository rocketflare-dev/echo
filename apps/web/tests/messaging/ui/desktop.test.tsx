/** What Echo tells the desktop app around it: messages that notify, and the number on its icon. */
import {
  IDS,
  makeSession,
  makeTenant,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { Channel } from '@rocketflare/shared/channels/index'
import { QueryClient } from '@tanstack/react-query'
import { screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { messagingUi } from '@/messaging/ui'
import { DesktopBadge, waiting } from '@/messaging/ui/notifications/DesktopBadge'
import { noteForDesktop } from '@/messaging/ui/notifications/desktop'
import NotificationSettingsPage from '@/messaging/ui/notifications/NotificationSettingsPage'
import { channelKeys } from '@/messaging/ui/query-keys'
import { API, channel, uuid } from './harness'

const RECENT = `GET ${API}/notifications/recent`
let posted: { call: string; args: Record<string, unknown> }[] = []

function inDesktopApp() {
  vi.stubGlobal('navigator', {
    ...navigator,
    userAgent: 'Mozilla/5.0 (Macintosh) RocketflareShell/1.0',
  })
  vi.stubGlobal('__rocketflareShell', {
    kind: 'desktop',
    post: (text: string) => posted.push(JSON.parse(text)),
  })
}

beforeEach(() => {
  posted = []
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(async () => {
  await vi.runAllTimersAsync()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const item = (n: number) => ({
  title: `Sam ${n}`,
  body: 'hello',
  tag: uuid(n),
  url: `/open/${IDS.tenant}?to=x`,
})

function listening(channels: Channel[]) {
  const queryClient = new QueryClient()
  queryClient.setQueryData(channelKeys.list(), { items: channels })
  const tell = (entity: string) =>
    noteForDesktop({ type: 'entity.changed', payload: { entity } }, { queryClient })
  return { changes: (id: string) => tell(`messaging:changes.${id}`), tell }
}
const asked = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls.map(([input]) => String(input)).filter(url => url.includes('/recent'))

it('listens before anything can answer for a change, and never answers itself', () => {
  expect(messagingUi.extensions?.['realtime.handlers']?.[0]).toBe(noteForDesktop)
  inDesktopApp()
  expect(listening([channel({ kind: 'dm' })]).changes(channel().id)).toBe(false)
})

it('asks once for a burst in a direct message, and shows each message once', async () => {
  inDesktopApp()
  const items = [item(1)]
  const fetchMock = stubFetch({ [RECENT]: () => Response.json({ items }) })
  const { changes } = listening([channel({ kind: 'dm', name: null })])
  for (let i = 0; i < 5; i++) changes(channel().id)
  expect(asked(fetchMock)).toEqual([])
  await vi.advanceTimersByTimeAsync(4100)
  expect(asked(fetchMock)).toHaveLength(1)
  await waitFor(() => expect(posted).toHaveLength(1))
  expect(posted[0]).toMatchObject({
    call: 'notify',
    args: { id: uuid(1), title: 'Sam 1', body: 'hello', path: item(1).url },
  })
  items.push(item(2))
  changes(channel().id)
  await vi.advanceTimersByTimeAsync(4100)
  await waitFor(() => expect(posted).toHaveLength(2))
  expect(posted[1]?.args.id).toBe(uuid(2))
})

it('says how many when many come at once', async () => {
  inDesktopApp()
  stubFetch({ [RECENT]: { items: [11, 12, 13, 14].map(item) } })
  listening([channel({ kind: 'dm' })]).changes(channel().id)
  await vi.advanceTimersByTimeAsync(4100)
  await waitFor(() => expect(posted).toHaveLength(1))
  expect(posted[0]?.args).toMatchObject({ title: '4 new messages' })
})

it('asks about a channel only for a mention, or where every message notifies', async () => {
  inDesktopApp()
  const fetchMock = stubFetch({ [RECENT]: { items: [] } })
  const [plain, all, muted, other] = [uuid(21), uuid(22), uuid(23), uuid(24)]
  const { changes, tell } = listening([
    channel({ id: plain }),
    channel({ id: all, notify: 'all' }),
    channel({ id: muted, kind: 'dm', notify: 'muted' }),
  ])
  changes(plain)
  changes(other)
  changes(muted)
  await vi.advanceTimersByTimeAsync(5000)
  expect(asked(fetchMock)).toEqual([])
  changes(all)
  await vi.advanceTimersByTimeAsync(5000)
  expect(asked(fetchMock)).toHaveLength(1)
  changes(plain)
  tell('messaging:mentions')
  await vi.advanceTimersByTimeAsync(5000)
  expect(asked(fetchMock)[1]).toContain(plain)
  for (const url of asked(fetchMock)) expect(url).not.toMatch(new RegExp(`${other}|${muted}`))
})

it('asks for nothing in a browser', async () => {
  const fetchMock = stubFetch({ [RECENT]: { items: [item(31)] } })
  listening([channel({ kind: 'dm' })]).changes(channel().id)
  await vi.advanceTimersByTimeAsync(5000)
  expect(asked(fetchMock)).toEqual([])
})

it('counts mentions and unread direct messages on the icon', async () => {
  inDesktopApp()
  const items = [
    channel({ id: uuid(41), unread: true }),
    channel({ id: uuid(42), unread: true, unreadMentions: 2 }),
    channel({ id: uuid(43), kind: 'dm', unread: true }),
    channel({ id: uuid(44), kind: 'dm', unread: true, notify: 'muted' }),
  ]
  expect(waiting(items)).toBe(3)
  stubFetch({ [`GET ${API}/channels`]: { items } })
  renderWithProviders(<DesktopBadge />, {
    session: { ...makeSession(), tenant: makeTenant({ role: 'member' }) },
  })
  await waitFor(() =>
    expect(posted).toContainEqual(expect.objectContaining({ call: 'badge', args: { count: 3 } }))
  )
})

it('says in the settings that this app shows them itself', async () => {
  inDesktopApp()
  stubFetch({ [`GET ${API}/notifications/settings`]: { quietHours: null, publicKey: null } })
  renderWithProviders(<NotificationSettingsPage />)
  expect(await screen.findByRole('heading', { name: 'This app' })).toBeVisible()
  expect(screen.getByText(/The app shows a notification/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull()
})
