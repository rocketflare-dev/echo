/**
 * What the UI decides about browser notifications, against a fake of the browser's own push API
 * (jsdom has none) and of the routes. What is sent, and when, is the server's.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import {
  errorResponse,
  IDS,
  jsonResponse,
  makeSession,
  makeTenant,
  renderWithProviders,
  requestBody,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { Channel } from '@rocketflare/shared/channels/index'
import { openMessagePath } from '@rocketflare/shared/notifications/index'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { messagingUi } from '@/messaging/ui'
import { ChannelList } from '@/messaging/ui/channels/ChannelList'
import NotificationSettingsPage from '@/messaging/ui/notifications/NotificationSettingsPage'
import { NotificationsInvite } from '@/messaging/ui/notifications/NotificationsInvite'
import { NotificationsKeeper } from '@/messaging/ui/notifications/NotificationsKeeper'
import { NotificationsLink } from '@/messaging/ui/notifications/NotificationsLink'
import OpenPage from '@/messaging/ui/notifications/OpenPage'
import { BASE, CHANNEL, channel, show, uuid } from './harness'

const API = '/api/messaging/notifications'
const KEY = 'BPk' // any base64url: the fake browser only keeps the bytes
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/one'
const WEB = path.resolve(__dirname, '../../..')
const publicFile = (name: string) => readFileSync(path.join(WEB, 'src/ui/public', name), 'utf8')

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
  Reflect.deleteProperty(navigator, 'userAgent')
})

/** The browser's push API: one registration, at most one subscription. */
function fakeBrowser({
  permission = 'default' as NotificationPermission,
  subscribed = false,
} = {}) {
  let held: ReturnType<typeof make> | null = null
  let made = 0
  const make = (key?: Uint8Array) => {
    const endpoint = made++ ? `${ENDPOINT}-${made}` : ENDPOINT
    const subscription = {
      endpoint,
      options: { applicationServerKey: key?.buffer },
      toJSON: () => ({ endpoint, keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } }),
      unsubscribe: vi.fn(async () => {
        if (held === subscription) held = null
        return true
      }),
    }
    return subscription
  }
  if (subscribed) held = make()
  const subscribe = vi.fn(async (options: { applicationServerKey: Uint8Array }) => {
    held = make(options.applicationServerKey)
    return held
  })
  const registration = { pushManager: { getSubscription: async () => held, subscribe } }
  const worker = Object.assign(new EventTarget(), {
    register: vi.fn(async () => registration),
    getRegistration: async () => registration,
    ready: Promise.resolve(registration),
  })
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: worker })
  const notification = {
    permission,
    requestPermission: vi.fn(async () => {
      notification.permission = 'granted'
      return 'granted' as const
    }),
  }
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', notification)
  return { worker, notification, subscribe, held: () => held }
}

const settings = (patch: object = {}) => ({ quietHours: null, publicKey: KEY, ...patch })
const routes = (patch: object = {}) => ({
  [`GET ${API}/settings`]: settings(patch),
  [`POST ${API}/devices`]: () => new Response(null, { status: 204 }),
  [`POST ${API}/devices/remove`]: () => new Response(null, { status: 204 }),
})

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{pathname + search}</output>
}
const where = () => screen.getByTestId('where').textContent

const member = () => ({ ...makeSession(), tenant: makeTenant({ role: 'member' }) })

describe('the service worker', () => {
  function load(tabs: object[] = []) {
    const listeners = new Map<string, (event: unknown) => void>()
    const self = {
      location: { origin: 'https://echo.test' },
      addEventListener: (name: string, run: (event: unknown) => void) => listeners.set(name, run),
      skipWaiting: vi.fn(),
      registration: { showNotification: vi.fn(async (_title: string, _options: object) => {}) },
      clients: { matchAll: async () => tabs, openWindow: vi.fn(async (_url: string) => {}) },
    }
    new Function('self', publicFile('sw.js'))(self)
    const fire = async (name: string, event: object) => {
      const waited: Promise<unknown>[] = []
      listeners.get(name)?.({ ...event, waitUntil: (p: Promise<unknown>) => waited.push(p) })
      await Promise.all(waited)
    }
    const push = (data: unknown) => fire('push', { data: { json: () => data } })
    const click = (url: unknown) =>
      fire('notificationclick', { notification: { close: vi.fn(), data: { url } } })
    return { self, listeners, fire, push, click }
  }
  const URL_ = openMessagePath(IDS.tenant, `/channels/${CHANNEL}?message=4`)

  it('R1 shows a push with its sender, text and address', async () => {
    const { self, push } = load()
    await push({ title: 'Sam in #general', body: 'hello', tag: 'm1', url: URL_ })
    expect(self.registration.showNotification).toHaveBeenCalledWith(
      'Sam in #general',
      expect.objectContaining({ body: 'hello', tag: 'm1', data: { url: URL_ } })
    )
  })

  it('R1 still shows a plain notification for a push it cannot read', async () => {
    const { self, fire } = load()
    await fire('push', {
      data: {
        json: () => {
          throw new SyntaxError('bad')
        },
      },
    })
    await fire('push', { data: null })
    expect(self.registration.showNotification.mock.calls.map(call => call[0])).toEqual([
      'Echo',
      'Echo',
    ])
    expect(self.registration.showNotification.mock.calls[0]?.[1]).toMatchObject({
      body: 'New message',
      data: { url: '/' },
    })
  })

  it('R1 has no fetch handler', () => {
    expect([...load().listeners.keys()]).not.toContain('fetch')
  })

  it('R1 a click focuses an open tab and tells it where to go', async () => {
    const tab = { focus: vi.fn(async () => {}), postMessage: vi.fn() }
    const { self, click } = load([tab])
    await click(URL_)
    expect(tab.focus).toHaveBeenCalled()
    expect(tab.postMessage).toHaveBeenCalledWith({ type: 'echo:open', url: URL_ })
    expect(self.clients.openWindow).not.toHaveBeenCalled()
  })

  it('R1 a click opens a window when none is open, and only ever on this app', async () => {
    const { self, click } = load()
    await click(URL_)
    for (const bad of ['//evil.test/x', 'https://evil.test/x', '/\\evil.test', '/\t/evil.test'])
      await click(bad)
    expect(self.clients.openWindow.mock.calls.map(call => call[0])).toEqual([
      URL_,
      '/',
      '/',
      '/',
      '/',
    ])
  })
})

describe('turning it on in this browser', () => {
  const page = (session = member()) =>
    renderWithProviders(
      <>
        <NotificationsKeeper />
        <NotificationSettingsPage />
      </>,
      { session }
    )

  it('R1 a test says whether it reached this browser, and what may hide it', async () => {
    const browser = fakeBrowser({ permission: 'granted', subscribed: true })
    localStorage.setItem('echo.push', 'on')
    const fetchMock = stubFetch({
      ...routes(),
      [`POST ${API}/test`]: () => new Response(null, { status: 202 }),
    })
    page()
    await userEvent.click(await screen.findByRole('button', { name: 'Send a test notification' }))
    const { nonce, endpoint } = await waitFor(
      () => requestBody(fetchMock, `POST ${API}/test`) as { nonce: string; endpoint: string }
    )
    expect(endpoint).toBe(ENDPOINT)
    const tell = (tag: string) =>
      act(() => {
        browser.worker.dispatchEvent(
          new MessageEvent('message', { data: { type: 'echo:arrived', tag } })
        )
      })
    tell('test:another')
    expect(screen.queryByText('It reached this browser.')).toBeNull()
    tell(`test:${nonce}`)
    expect(await screen.findByText('It reached this browser.')).toBeVisible()
    expect(screen.getByText(/This device is hiding it/)).toBeVisible()
  })

  it('R1 asks the browser only on a click, then subscribes with the server key', async () => {
    const browser = fakeBrowser()
    const fetchMock = stubFetch(routes())
    page()
    const button = await screen.findByRole('button', { name: 'Turn on' })
    expect(browser.notification.requestPermission).not.toHaveBeenCalled()
    await userEvent.click(button)
    expect(await screen.findByRole('button', { name: 'Turn off' })).toBeVisible()
    expect(browser.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true })
    )
    expect(requestBody(fetchMock, `POST ${API}/devices`)).toEqual({
      endpoint: ENDPOINT,
      keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) },
    })
  })

  it('R1 turning off unsubscribes, tells the server and stays off', async () => {
    const browser = fakeBrowser({ permission: 'granted', subscribed: true })
    const fetchMock = stubFetch(routes())
    const first = page()
    await userEvent.click(await screen.findByRole('button', { name: 'Turn off' }))
    expect(await screen.findByText('Off in this browser.')).toBeVisible()
    expect(browser.held()).toBeNull()
    expect(requestBody(fetchMock, `POST ${API}/devices/remove`)).toEqual({ endpoint: ENDPOINT })

    first.unmount()
    browser.subscribe.mockClear()
    page()
    expect(await screen.findByText('Off in this browser.')).toBeVisible()
    expect(browser.subscribe).not.toHaveBeenCalled()
  })

  it('R1 renews the device when Echo opens, and subscribes anew for another person', async () => {
    const browser = fakeBrowser({ permission: 'granted', subscribed: true })
    const old = browser.held()
    localStorage.setItem('echo.push', 'on')
    localStorage.setItem('echo.push.user', uuid(77))
    const fetchMock = stubFetch(routes())
    page()
    await waitFor(() => expect(requestBody(fetchMock, `POST ${API}/devices`)).toBeDefined())
    expect(old?.unsubscribe).toHaveBeenCalled()
    expect(browser.held()?.endpoint).not.toBe(ENDPOINT)
    await waitFor(() => expect(localStorage.getItem('echo.push.user')).toBe(IDS.user))
    expect(browser.notification.requestPermission).not.toHaveBeenCalled()
  })

  it('R1 renews the device again when the workspace changes', async () => {
    fakeBrowser({ permission: 'granted', subscribed: true })
    localStorage.setItem('echo.push', 'on')
    const session = member()
    const other = makeTenant({ id: uuid(5000), name: 'Other', role: 'member' })
    const fetchMock = stubFetch({
      ...routes(),
      'POST /auth/select-tenant': { ...session, tenant: other },
    })
    const posted = () =>
      fetchMock.mock.calls.filter(([input]) => String(input).endsWith(`${API}/devices`))
    function Switch() {
      const { selectTenant } = useAuth()
      return (
        <button type="button" onClick={() => selectTenant(other.id)}>
          Switch
        </button>
      )
    }
    renderWithProviders(
      <>
        <NotificationsKeeper />
        <Switch />
      </>,
      { session }
    )
    await waitFor(() => expect(posted()).toHaveLength(1))
    await userEvent.click(screen.getByRole('button', { name: 'Switch' }))
    await waitFor(() => expect(posted()).toHaveLength(2))
  })

  it('R1 signing out unsubscribes this browser, however the session ended', async () => {
    const browser = fakeBrowser({ permission: 'granted', subscribed: true })
    const fetchMock = stubFetch({})
    renderWithProviders(<NotificationsKeeper />, { session: null })
    await waitFor(() => expect(browser.held()).toBeNull())
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes(API))).toBe(false)
  })

  it('R1 is mounted on every page and linked from the account page', () => {
    expect(messagingUi.extensions?.['app.root']).toContain(NotificationsKeeper)
    expect(messagingUi.extensions?.['account.sections']).toContain(NotificationsLink)
  })

  it('R1 says when the browser blocks them, or the server cannot send', async () => {
    fakeBrowser({ permission: 'denied' })
    stubFetch(routes())
    const first = page()
    expect(await screen.findByText(/Blocked in your browser's settings/)).toBeVisible()
    first.unmount()
    fakeBrowser()
    stubFetch(routes({ publicKey: null }))
    page()
    expect(await screen.findByText("This server can't send notifications.")).toBeVisible()
  })

  it('R1 offers once, and never again after Not now', async () => {
    const browser = fakeBrowser()
    stubFetch(routes())
    const first = renderWithProviders(<NotificationsInvite />, { session: member() })
    await userEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull()
    expect(browser.notification.requestPermission).not.toHaveBeenCalled()
    first.unmount()
    renderWithProviders(<NotificationsInvite />, { session: member() })
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull()
  })

  it('R5 says a browser without push is not supported', async () => {
    stubFetch(routes())
    page()
    expect(await screen.findByText(/Not supported/)).toBeVisible()
  })

  it('R5 on an iPhone in Safari, gives the two steps to the home screen', async () => {
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
    })
    stubFetch(routes())
    page()
    expect(await screen.findByText(/add Echo to your home screen first/)).toBeVisible()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull()
  })

  it('R5 the app is installable: a standalone manifest, its icons and the touch icon', () => {
    const manifest = JSON.parse(publicFile('manifest.webmanifest'))
    expect(manifest).toMatchObject({ name: 'Echo', display: 'standalone', start_url: '/' })
    const html = readFileSync(path.join(WEB, 'src/ui/index.html'), 'utf8')
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"')
    expect(html).toContain('rel="apple-touch-icon" href="/icon-180.png"')
    for (const [file, size] of [
      ['icon-180.png', 180],
      ['icon-192.png', 192],
      ['icon-512.png', 512],
    ] as const) {
      const png = readFileSync(path.join(WEB, 'src/ui/public', file))
      expect(png.readUInt32BE(16)).toBe(size)
    }
    expect(publicFile('_headers')).toMatch(/\/sw\.js\n {2}Cache-Control: no-cache/)
  })
})

describe('quiet hours', () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const PUT = `PUT ${API}/settings`
  const form = (quietHours: object | null = null) => {
    let saved = settings({ quietHours })
    const fetchMock = stubFetch({
      ...routes(),
      [`GET ${API}/settings`]: () => jsonResponse(saved),
      [PUT]: (init: RequestInit | undefined) => {
        saved = { ...saved, ...JSON.parse(String(init?.body)) }
        return jsonResponse(saved)
      },
    })
    renderWithProviders(<NotificationSettingsPage />, { session: member() })
    return fetchMock
  }
  const toggle = () => screen.findByRole('checkbox', { name: 'Use quiet hours' })
  const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }))

  it('R3 saves quiet hours with this browser’s time zone, and removes them', async () => {
    const fetchMock = form()
    await userEvent.click(await toggle())
    expect(screen.getByText(new RegExp(zone))).toBeVisible()
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '18:30' } })
    await save()
    expect(await screen.findByRole('status')).toHaveTextContent('Saved')
    expect(requestBody(fetchMock, PUT)).toEqual({
      quietHours: { start: '18:30', end: '07:00', timeZone: zone },
    })
    fetchMock.mockClear()
    await userEvent.click(await toggle())
    await save()
    await waitFor(() => expect(requestBody(fetchMock, PUT)).toEqual({ quietHours: null }))
  })

  it('R3 refuses an end that equals the start, saying why', async () => {
    const fetchMock = form({ start: '22:00', end: '07:00', timeZone: zone })
    expect(await toggle()).toBeChecked()
    fireEvent.change(screen.getByLabelText('Until'), { target: { value: '22:00' } })
    await save()
    expect(screen.getByText(/different time than they start/)).toBeVisible()
    expect(requestBody(fetchMock, PUT)).toBeUndefined()
  })
})

describe('opening what a notification is about', () => {
  const other = makeTenant({ id: uuid(5000), name: 'Other', role: 'member' })
  const to = `/channels/${CHANNEL}?message=4`
  const open = (route: string, extra: object = {}) => {
    const base = member()
    const session = { ...base, tenants: [base.tenant, other] }
    const fetchMock = stubFetch({
      'POST /auth/select-tenant': { ...session, tenant: other },
      ...extra,
    })
    renderWithProviders(
      <>
        <NotificationsKeeper />
        <Routes>
          <Route path="/open/:tenantId" element={<OpenPage />} />
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </>,
      { route, session }
    )
    return fetchMock
  }

  it('R1 goes to the message in the selected workspace without switching', async () => {
    const fetchMock = open(openMessagePath(IDS.tenant, to))
    await waitFor(() => expect(where()).toBe(to))
    expect(requestBody(fetchMock, 'POST /auth/select-tenant')).toBeUndefined()
  })

  it('R1 switches workspace first, then goes to the message', async () => {
    const fetchMock = open(openMessagePath(other.id, to))
    await waitFor(() => expect(where()).toBe(to))
    expect(requestBody(fetchMock, 'POST /auth/select-tenant')).toEqual({ tenantId: other.id })
  })

  it('R1 says so for a workspace the reader is not in', async () => {
    open(openMessagePath(uuid(6000), to))
    expect(await screen.findByText("You're not in that workspace")).toBeVisible()
    expect(screen.getByRole('link', { name: 'Go to home' })).toHaveAttribute('href', '/')
  })

  it('R1 never leaves the app for an address elsewhere', async () => {
    open(openMessagePath(IDS.tenant, '//evil.test/x'))
    await waitFor(() => expect(where()).toBe('/'))
  })

  it('R1 an open tab goes where the service worker says', async () => {
    const browser = fakeBrowser()
    open('/elsewhere')
    const say = (url: string) =>
      act(() => {
        browser.worker.dispatchEvent(
          new MessageEvent('message', { data: { type: 'echo:open', url } })
        )
      })
    await screen.findByTestId('where')
    say('https://evil.test/')
    expect(where()).toBe('/elsewhere')
    say(openMessagePath(IDS.tenant, to))
    await waitFor(() => expect(where()).toBe(to))
  })
})

describe('a conversation’s own setting', () => {
  const PUT = `PUT ${BASE}/notify`
  const bell = (name: string) => screen.findByRole('button', { name: `Notifications: ${name}` })
  /** A server that keeps what was saved, as the refetch after a save reads it. */
  function conversation(props: Partial<Channel> = {}, refuse = false) {
    let saved = channel(props)
    return show({
      routes: {
        'GET /api/messaging/channels': () => jsonResponse({ items: [saved] }),
        [`GET ${BASE}`]: () => jsonResponse(saved),
        [PUT]: (init: RequestInit | undefined) => {
          if (refuse) return errorResponse(403, 'No', 'not_in_channel')
          saved = { ...saved, notify: JSON.parse(String(init?.body)).level }
          return jsonResponse(saved)
        },
      },
    })
  }
  const choices = () =>
    within(screen.getByRole('group', { name: 'Notify me about' })).getAllByRole('button')

  it('R7 marks Mentions only until a person changes it', async () => {
    const { user } = conversation()
    await user.click(await bell('Mentions only'))
    expect(choices().map(b => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['All messages', 'false'],
      ['Mentions only', 'true'],
      ['Muted', 'false'],
    ])
  })

  it('R2 saves the level chosen and shows it at once', async () => {
    const { user, fetchMock } = conversation()
    await user.click(await bell('Mentions only'))
    await user.click(screen.getByRole('button', { name: 'Muted' }))
    expect(await bell('Muted')).toBeVisible()
    expect(requestBody(fetchMock, PUT)).toEqual({ level: 'muted' })
    const panel = screen.getByRole('group', { name: 'Your conversations' })
    expect(within(panel).getByRole('img', { name: 'Muted' })).toBeVisible()
  })

  it('R2 puts it back when the server refuses', async () => {
    const { user, sent } = conversation({}, true)
    await user.click(await bell('Mentions only'))
    await user.click(screen.getByRole('button', { name: 'All messages' }))
    await waitFor(() => expect(sent('PUT', `${BASE}/notify`)).toHaveLength(1))
    expect(await bell('Mentions only')).toBeVisible()
  })

  it('R2 offers a direct message only On and Muted, and saves On as mentions', async () => {
    const { user, fetchMock } = conversation({ kind: 'dm', name: null, notify: 'muted' })
    await user.click(await bell('Muted'))
    expect(choices().map(b => b.textContent)).toEqual(['On', 'Muted'])
    await user.click(screen.getByRole('button', { name: 'On' }))
    await waitFor(() => expect(requestBody(fetchMock, PUT)).toEqual({ level: 'mentions' }))
  })

  it('R2 Esc closes the menu, and someone not in the channel has none', async () => {
    const { user } = conversation()
    await user.click(await bell('Mentions only'))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Notify me about' })).toBeNull()
    expect(await bell('Mentions only')).toHaveFocus()
  })

  it('R2 has no bell for someone who has not joined', async () => {
    conversation({ isMember: false })
    await screen.findByRole('button', { name: 'Join channel' })
    expect(screen.queryByRole('button', { name: /^Notifications:/ })).toBeNull()
  })
})

describe('muted in the panel', () => {
  const named = (n: number, name: string, patch: Partial<Channel> = {}) =>
    channel({ id: uuid(n), name, ...patch })
  const list = (items: Channel[]) => {
    stubFetch({ 'GET /api/messaging/channels': { items } })
    renderWithProviders(<ChannelList />, { session: member() })
  }
  const rows = async () => {
    const section = await screen.findByRole('region', { name: 'Channels' })
    await within(section).findByText('alpha')
    return within(section)
      .getAllByRole('listitem')
      .map(li => li.querySelector('a') as HTMLAnchorElement)
  }

  it('R10 is dimmed with a bell-slash, not bold, and not moved up as unread', async () => {
    list([named(1, 'alpha'), named(2, 'zulu', { unread: true, notify: 'muted' })])
    const [first, muted] = await rows()
    expect(first).toHaveTextContent('alpha')
    expect(muted).toHaveTextContent('zulu')
    expect(muted).toHaveAttribute('data-muted')
    expect(muted).not.toHaveAttribute('data-unread')
    expect(muted).not.toHaveClass('font-semibold')
    expect(muted).not.toHaveTextContent('unread')
    expect(within(muted as HTMLElement).getByRole('img', { name: 'Muted' })).toBeInTheDocument()
  })

  it('R10 still shows the count of unread mentions, where it is', async () => {
    list([
      named(1, 'alpha'),
      named(2, 'zulu', { unread: true, unreadMentions: 3, notify: 'muted' }),
    ])
    const [first, muted] = await rows()
    expect(first).toHaveTextContent('alpha')
    expect(muted).toHaveTextContent('zulu')
    expect(muted).toHaveTextContent('3 unread mentions')
    expect(muted).not.toHaveClass('font-semibold')
  })
})
