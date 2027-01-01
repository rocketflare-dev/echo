/** Apps that post in: their cards and labels in a conversation, Settings → Apps, and a channel's Apps section. */
import { errorResponse, renderWithProviders, stubFetch } from '@rocketflare/kit-testkit/integration'
import {
  type App,
  appKeySchema,
  appListSchema,
  channelAppsSchema,
} from '@rocketflare/shared/apps/index'
import { messageCardSchema } from '@rocketflare/shared/cards/index'
import { messageSchema } from '@rocketflare/shared/messages/index'
import { reportSchema } from '@rocketflare/shared/reports/index'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AppPage from '@/messaging/ui/apps/AppPage'
import AppsSettings from '@/messaging/ui/apps/AppsSettings'
import { ChannelApps } from '@/messaging/ui/apps/ChannelApps'
import { ReportRow } from '@/messaging/ui/reports/ReportRow'
import { API, CHANNEL, channel, message, mine, SAM, show, uuid } from './harness'

const APP = uuid(800_001)
const KEY = `echoapp_${'k'.repeat(43)}`
const APPS = `${API}/apps`

const card = messageCardSchema.parse({
  above: 'Heads *up*',
  title: 'Deploy 42',
  url: 'https://ci.example.com/42',
  status: { label: 'Firing', tone: 'bad' },
  text: 'See _the log_',
  fields: [
    { name: 'Branch', value: '*main*' },
    { name: 'Commit', value: 'abc123', url: 'https://ci.example.com/abc' },
  ],
  actions: [{ label: 'Open run', url: 'https://ci.example.com/run' }],
})

const fromApp = (seq: number, patch: Parameters<typeof message>[1] = {}) =>
  messageSchema.parse(
    message(seq, {
      author: { id: APP, name: 'Deploys', avatarUrl: null },
      app: { id: APP },
      ...patch,
    })
  )

const app = (patch: Partial<App> = {}): App => ({
  id: APP,
  name: 'Deploys',
  pictureUrl: null,
  mayNotify: false,
  service: null,
  events: [],
  addedBy: { id: SAM.id, name: SAM.name },
  createdAt: new Date(Date.UTC(2026, 0, 1)),
  lastPostedAt: null,
  keyHint: 'wxyz',
  oldKeyUntil: null,
  channels: [{ id: CHANNEL, name: 'general', kind: 'public', canRemove: true }],
  elsewhere: [],
  canEdit: true,
  canRevoke: true,
  ...patch,
})

const made = appKeySchema.parse({
  app: app(),
  key: KEY,
  url: 'https://echo.example.com',
  slackUrl: `https://echo.example.com/api/hooks/messaging/apps/${APP}/slack?key=${KEY}`,
  serviceUrl: null,
})

const own = [channel(), channel({ id: uuid(900_002), name: 'secret', kind: 'private' })]

const Where = () => {
  const { pathname, search } = useLocation()
  return <p data-testid="at">{pathname + search}</p>
}

/** The app's pages at their addresses, and anywhere else only its address. */
const Pages = () => (
  <Routes>
    {['/settings/apps', '/channels/:channelId/apps'].flatMap(path =>
      ['new', ':appId'].map(one => (
        <Route key={path + one} path={`${path}/${one}`} element={<AppPage />} />
      ))
    )}
    <Route path="*" element={<Where />} />
  </Routes>
)
const NEW = '/settings/apps/new'
const ONE = `/settings/apps/${APP}`

function mount(node: ReactElement, routes: Record<string, unknown>, route = '/') {
  const fetchMock = stubFetch({
    [`GET ${API}/channels`]: { items: own },
    [`GET ${API}/channels/browse`]: {
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    },
    ...routes,
  })
  const view = renderWithProviders(node, { route })
  const sent = (method: string, path: string) =>
    fetchMock.mock.calls
      .filter(
        ([input, init]) =>
          (init?.method ?? 'GET') === method && new URL(String(input), 'http://x').pathname === path
      )
      .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined))
  return { ...view, sent, user: userEvent.setup() }
}

afterEach(() => vi.unstubAllGlobals())

describe('an app’s message', () => {
  it('R1 draws the card in place of the body, with marks in the words above and the text only', async () => {
    show({ items: [fromApp(1, { card, body: 'the whole card as words' })] })
    const title = await screen.findByRole('link', { name: 'Deploy 42' })
    expect(title).toHaveAttribute('href', 'https://ci.example.com/42')
    expect(title).toHaveAttribute('target', '_blank')
    expect(title).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByText('the whole card as words')).not.toBeInTheDocument()
    expect(screen.getByText('up').tagName).toBe('STRONG')
    expect(screen.getByText('the log').tagName).toBe('EM')
    expect(screen.getByText('*main*')).toBeInTheDocument()
    expect(screen.getByText('Firing')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'abc123' })).toHaveAttribute(
      'href',
      'https://ci.example.com/abc'
    )
    expect(screen.getByRole('link', { name: 'Open run' })).toHaveAttribute(
      'href',
      'https://ci.example.com/run'
    )
  })

  it('R1 names a detail its icon stands for, and a card with no address opens its first button’s', async () => {
    const { url: _none, ...rest } = card
    const field = { name: 'Branch', value: 'faster', icon: 'branch' as const }
    show({
      items: [
        fromApp(1, {
          card: { ...rest, source: { name: 'acme/shop' }, fields: [field] },
          body: 'x',
        }),
      ],
    })
    expect(await screen.findByRole('link', { name: 'Deploy 42' })).toHaveAttribute(
      'href',
      'https://ci.example.com/run'
    )
    expect(screen.getByText('Branch')).toHaveClass('sr-only')
    expect(screen.getByText('acme/shop')).toBeInTheDocument()
  })

  it('R1 shows the app’s picture on a card whose status has no icon, and only there', async () => {
    const author = { id: APP, name: 'Deploys', avatarUrl: '/deploys.png' }
    const stopped = { ...card, status: { label: 'Stopped', tone: 'neutral' as const } }
    const { container } = show({
      items: [fromApp(1, { author, card: stopped }), fromApp(2, { author, card })],
    })
    await screen.findByText('Stopped')
    const pictures = [...container.querySelectorAll('[data-card]')].map(one =>
      one.querySelector('img')?.getAttribute('src')
    )
    expect(pictures).toEqual(['/deploys.png', undefined])
  })

  it('R1 says App beside the name, opens no profile, and groups a second message', async () => {
    show({ items: [fromApp(1), fromApp(2)] })
    await screen.findByText('message 2')
    expect(screen.getAllByText('App', { exact: true })).toHaveLength(1)
    expect(screen.getAllByText('Deploys')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /Deploys/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit message' })).not.toBeInTheDocument()
  })

  it('R1 says which app a person posted through, and starts a new run for it', async () => {
    show({
      items: [mine(1), mine(2, { via: 'Claude' }), mine(3, { via: 'Claude' })],
    })
    await screen.findByText('message 3')
    expect(screen.getAllByText('via Claude')).toHaveLength(1)
    expect(screen.getAllByText('Me')).toHaveLength(2)
  })

  it('R1 a card a person posted is not offered for editing', async () => {
    show({ items: [mine(1, { card })] })
    await screen.findByRole('link', { name: 'Deploy 42' })
    expect(screen.queryByRole('button', { name: 'Edit message' })).not.toBeInTheDocument()
  })
})

describe('Settings, Apps', () => {
  const list = (items: App[]) => ({ [`GET ${APPS}`]: appListSchema.parse({ items }) })

  it('R8 says a private channel is there and whom to ask, never its name', async () => {
    mount(
      <AppsSettings />,
      list([app({ channels: [], elsewhere: [{ contact: { id: SAM.id, name: 'Ben' } }] })])
    )
    expect(
      await screen.findByText('Posts in a private channel you’re not in. Ask Ben about it.')
    ).toBeInTheDocument()
  })

  it('gives a fling’s app no new key and no steps of another service', async () => {
    mount(<Pages />, list([app({ service: 'fling', events: ['publishes'] })]), ONE)
    expect(await screen.findByText(/remove it on the fling and add it again/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New key' })).not.toBeInTheDocument()
    expect(screen.queryByText(/webhook, tick/)).not.toBeInTheDocument()
  })

  it('an app’s page says who added it, when it last posted, and how its key ends', async () => {
    mount(<Pages />, list([app()]), ONE)
    expect(await screen.findByText(/Added by Sam Other/)).toHaveTextContent('Never posted.')
    expect(screen.getByText('Ends in wxyz.')).toBeInTheDocument()
  })

  it('R3 adds an app, shows the key once with a curl line, and keeps it out of the cache', async () => {
    const { user, sent, queryClient } = mount(
      <Pages />,
      { ...list([]), [`POST ${APPS}`]: made },
      NEW
    )
    await user.type(await screen.findByRole('textbox', { name: 'Name' }), 'Deploys')
    await user.click(screen.getByRole('button', { name: 'Add app' }))
    expect(await screen.findByText('Choose a channel')).toBeInTheDocument()
    await user.click(await screen.findByRole('checkbox', { name: /secret/ }))
    expect(
      screen.getByText('Owners and admins will see the app’s name, but not the channel’s.')
    ).toBeInTheDocument()
    const notify = screen.getByRole('checkbox', { name: /May notify everyone/ })
    expect(notify).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Add app' }))

    expect(await screen.findByText('Copy these now. They are shown once.')).toBeInTheDocument()
    expect(sent('POST', APPS)).toEqual([
      { name: 'Deploys', mayNotify: false, channelIds: [uuid(900_002)] },
    ])
    expect(screen.getByText(made.slackUrl)).toBeInTheDocument()
    expect(screen.getByText(/^curl -X POST/)).toHaveTextContent(
      `curl -X POST 'https://echo.example.com/api/hooks/messaging/apps/v1/messages' -H 'Authorization: Bearer ${KEY}'`
    )
    await user.click(screen.getByRole('button', { name: 'Copy key' }))
    expect(await navigator.clipboard.readText()).toBe(KEY)
    const held = JSON.stringify([
      queryClient
        .getQueryCache()
        .getAll()
        .map(q => q.state.data),
      queryClient
        .getMutationCache()
        .getAll()
        .map(m => m.state),
    ])
    expect(held).not.toContain('echoapp_')

    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByText(KEY)).not.toBeInTheDocument()
    expect(screen.getByTestId('at')).toHaveTextContent('/settings?tab=apps')
  })

  describe('a channel for it', () => {
    const start = async (answer: unknown) => {
      const view = mount(
        <Pages />,
        {
          ...list([]),
          [`GET ${API}/people`]: { items: [SAM] },
          [`POST ${APPS}`]: answer,
        },
        NEW
      )
      const { user } = view
      await user.type(await screen.findByRole('textbox', { name: 'Name' }), 'Gantry Stops')
      await user.click(screen.getByRole('checkbox', { name: 'Create a channel for it' }))
      return view
    }
    const add = () => screen.getByRole('button', { name: 'Add app' })

    it('R12 is made with the app, named after it until a name is typed, with its people', async () => {
      const { user, sent } = await start(made)
      const channelName = screen.getByRole('textbox', { name: 'Channel name' })
      expect(channelName).toHaveValue('gantry-stops')
      expect(screen.queryByRole('radio', { name: 'Community' })).not.toBeInTheDocument()
      await user.click(screen.getByRole('radio', { name: 'Private' }))
      await user.click(await screen.findByRole('checkbox', { name: /Sam Other/ }))
      await user.clear(channelName)
      await user.type(channelName, 'Stops')
      await user.click(add())
      await screen.findByText('Copy these now. They are shown once.')
      expect(sent('POST', APPS)).toEqual([
        {
          name: 'Gantry Stops',
          mayNotify: false,
          channelIds: [],
          newChannel: { kind: 'private', name: 'stops', userIds: [SAM.id] },
        },
      ])
    })

    it('R12 a name that is taken or wrong is said at its field, and can be put right', async () => {
      const { user, sent } = await start(() =>
        errorResponse(409, 'A public channel with this name already exists', 'channel_name_taken')
      )
      await user.click(add())
      const channelName = screen.getByRole('textbox', { name: 'Channel name' })
      await waitFor(() => expect(channelName).toBeInvalid())
      expect(channelName).toHaveAccessibleDescription(/already exists/)
      await user.type(channelName, '!')
      expect(channelName).toBeValid()
      await user.click(add())
      expect(channelName).toBeInvalid()
      expect(sent('POST', APPS)).toHaveLength(1)
    })
  })

  it('R2 shows the Slack-style address, key and all, ready to paste', async () => {
    const { user } = mount(
      <Pages />,
      {
        ...list([app()]),
        [`POST ${APPS}/${APP}/key`]: made,
      },
      ONE
    )
    await user.click(await screen.findByRole('button', { name: 'New key' }))
    await user.click(screen.getByRole('button', { name: 'It leaked: stop the old one now' }))
    await user.click(await screen.findByRole('button', { name: 'Copy Slack-style address' }))
    expect(await navigator.clipboard.readText()).toBe(made.slackUrl)
  })

  it('R4 may notify everyone is off at first, and is turned on by hand', async () => {
    const { user, sent } = mount(
      <Pages />,
      {
        ...list([app()]),
        [`PATCH ${APPS}/${APP}`]: app({ mayNotify: true }),
      },
      ONE
    )
    const notify = await screen.findByRole('checkbox', { name: /May notify everyone/ })
    expect(notify).not.toBeChecked()
    await user.click(notify)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent('PATCH', `${APPS}/${APP}`)).toEqual([{ name: 'Deploys', mayNotify: true }])
    )
  })

  it('R3 a new key asks what happens to the old one', async () => {
    const { user, sent } = mount(
      <Pages />,
      {
        ...list([app()]),
        [`POST ${APPS}/${APP}/key`]: made,
      },
      ONE
    )
    await user.click(await screen.findByRole('button', { name: 'New key' }))
    expect(
      screen.getByRole('button', { name: 'It leaked: stop the old one now' })
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Keep the old one for 24 hours' }))
    await screen.findByText('Copy these now. They are shown once.')
    expect(sent('POST', `${APPS}/${APP}/key`)).toEqual([{ keepOld: true }])
  })

  it('R3 revokes only after asking', async () => {
    const { user, sent } = mount(
      <Pages />,
      {
        ...list([app()]),
        [`DELETE ${APPS}/${APP}`]: () => new Response(null, { status: 204 }),
      },
      ONE
    )
    await user.click(await screen.findByRole('button', { name: 'Revoke' }))
    expect(sent('DELETE', `${APPS}/${APP}`)).toHaveLength(0)
    const dialog = screen.getByRole('dialog', { hidden: true, name: 'Revoke Deploys?' })
    await user.click(within(dialog).getByRole('button', { name: 'Revoke', hidden: true }))
    await waitFor(() => expect(sent('DELETE', `${APPS}/${APP}`)).toHaveLength(1))
  })

  it('R1 makes a chosen picture a small square before sending it', async () => {
    const drawImage = vi.fn()
    vi.stubGlobal('createImageBitmap', async () => ({ width: 600, height: 400, close: () => {} }))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA')
    const { user, sent } = mount(
      <Pages />,
      {
        ...list([app()]),
        [`PATCH ${APPS}/${APP}`]: app(),
      },
      ONE
    )
    await screen.findByRole('button', { name: 'Choose picture' })
    const png = new Uint8Array([0x89, 80, 78, 71, 13, 10, 26, 10])
    fireEvent.change(screen.getByTestId('app-picture'), {
      target: { files: [new File([png], 'a.png', { type: 'image/png' })] },
    })
    await screen.findByRole('button', { name: 'Remove picture' })
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 100, 0, 400, 400, 0, 0, 128, 128)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent('PATCH', `${APPS}/${APP}`)).toEqual([
        { name: 'Deploys', mayNotify: false, picture: 'AAAA' },
      ])
    )
    vi.restoreAllMocks()
  })
})

describe('a channel’s Apps', () => {
  const at = `GET ${API}/channels/${CHANNEL}/apps`
  const answer = (items: App[], canAdd: boolean, outsidersRead = false) => ({
    [at]: channelAppsSchema.parse({ items, canAdd, outsidersRead }),
  })

  it('R3 shows every reader the apps, and Add only where they may', async () => {
    mount(
      <ChannelApps channelId={CHANNEL} />,
      answer([app({ canEdit: false, canRevoke: false, channels: [] })], false)
    )
    expect(await screen.findByText('Deploys')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('R3 adding says who reads the posts and who sees the name', async () => {
    const { user, sent } = mount(
      <Pages />,
      {
        [`GET ${API}/channels/${CHANNEL}`]: channel({ kind: 'private' }),
        ...answer([], true, true),
        [`POST ${APPS}`]: made,
      },
      `/channels/${CHANNEL}/apps/new`
    )
    expect(
      await screen.findByText(/People from outside the workspace read this channel/)
    ).toBeInTheDocument()
    expect(screen.getByText(/but not the channel’s/)).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Deploys')
    await user.click(screen.getByRole('button', { name: 'Add app' }))
    await screen.findByText('Copy these now. They are shown once.')
    expect(sent('POST', APPS)).toEqual([
      { name: 'Deploys', mayNotify: false, channelIds: [CHANNEL] },
    ])
  })
})

describe('a report of an app’s message', () => {
  it('R1 names the app, and nobody', () => {
    const report = reportSchema.parse({
      id: uuid(1),
      kind: 'message',
      reason: 'other',
      note: '',
      reporter: { id: SAM.id, name: SAM.name, email: 'sam@example.com', avatarUrl: null },
      about: null,
      at: new Date(0),
      message: {
        body: 'Buy now',
        app: 'Houston',
        mentions: [],
        files: [],
        sentAt: new Date(0),
        place: 'public',
        channelName: 'general',
        removable: true,
      },
      settled: null,
    })
    renderWithProviders(<ReportRow report={report} busy={false} onSettle={() => {}} />)
    expect(screen.getByText('From Houston, an app. Reported by Sam Other.')).toBeInTheDocument()
  })
})

describe('ready-made apps', () => {
  const list = (items: App[]) => ({ [`GET ${APPS}`]: appListSchema.parse({ items }) })
  const HOOK = `https://echo.example.com/api/hooks/messaging/apps/github?key=${KEY}`
  const github = { service: 'github' as const, events: ['pull_requests', 'failed_checks'] }
  const madeFor = appKeySchema.parse({
    ...made,
    app: app({ name: 'GitHub', ...github }),
    serviceUrl: HOOK,
  })
  const mark = { 'GET /app-pictures/github.png': () => new Response(new Uint8Array([1, 2, 3])) }

  it('R10 GitHub fills in the name, picture and events, and says where to paste the address', async () => {
    const { user, sent } = mount(
      <Pages />,
      { ...list([]), ...mark, [`POST ${APPS}`]: madeFor },
      NEW
    )
    await user.click(await screen.findByRole('radio', { name: 'GitHub' }))
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('GitHub')
    expect(screen.getByRole('checkbox', { name: 'Releases' })).toBeChecked()
    expect(
      screen.getByRole('checkbox', { name: 'Failed workflow runs and their fixes' })
    ).not.toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'Failed workflow runs and their fixes' }))
    await user.click(screen.getByRole('checkbox', { name: 'Issues' }))
    await user.click(screen.getByRole('checkbox', { name: 'Releases' }))
    await user.click(await screen.findByRole('checkbox', { name: /secret/ }))
    await user.click(screen.getByRole('button', { name: 'Add app' }))

    await user.click(await screen.findByRole('button', { name: 'Copy address' }))
    expect(await navigator.clipboard.readText()).toBe(HOOK)
    expect(sent('POST', APPS)).toEqual([
      {
        name: 'GitHub',
        mayNotify: false,
        channelIds: [uuid(900_002)],
        ...github,
        picture: 'AQID',
      },
    ])
    const steps = screen.getByRole('list', { name: 'Setting up GitHub' })
    expect(steps).toHaveTextContent('Payload URL')
    expect(steps).toHaveTextContent('tick Pull requests, Workflow runs.')
    expect(screen.getByText(/works like a password/)).toBeInTheDocument()
    expect(screen.getByText('For something else').closest('details')).not.toHaveAttribute('open')
  })

  it('R10 keeps a name the person typed, and Something else sends no service', async () => {
    const { user } = mount(<Pages />, list([]), NEW)
    const name = await screen.findByRole('textbox', { name: 'Name' })
    await user.click(screen.getByRole('radio', { name: 'Linear' }))
    expect(name).toHaveValue('Linear')
    expect(screen.getByRole('checkbox', { name: 'Project updates' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Something else' }))
    expect(name).toHaveValue('')
    expect(screen.queryByRole('checkbox', { name: 'Project updates' })).not.toBeInTheDocument()
    await user.type(name, 'Tickets')
    await user.click(screen.getByRole('radio', { name: 'Linear' }))
    expect(name).toHaveValue('Tickets')
  })

  it('R10 tells one GitHub app from another by what it posts, where and when, and a row opens its page', async () => {
    const other = app({
      id: uuid(800_002),
      name: 'GitHub deploys',
      service: 'github',
      events: ['deployments'],
      lastPostedAt: new Date(),
    })
    mount(<AppsSettings />, list([app({ name: 'GitHub', ...github }), other, app({ id: uuid(3) })]))
    const row = await screen.findByRole('listitem', { name: 'GitHub deploys' })
    expect(row).toHaveTextContent('Posts: Deploys')
    expect(row).toHaveTextContent('To: general')
    expect(within(row).getByRole('link')).toHaveAttribute('href', `/settings/apps/${uuid(800_002)}`)
    const first = screen.getByRole('listitem', { name: 'GitHub' })
    expect(first).toHaveTextContent('Posts: Pull requests, Failed runs')
    expect(first).toHaveTextContent('Last posted: Never')
    expect(screen.getByRole('listitem', { name: 'Deploys' })).toHaveTextContent('Whatever it sends')
    expect(screen.getByRole('link', { name: 'Add app' })).toHaveAttribute('href', NEW)
  })

  it('R10 its events and its channels are changed together, on a page that says where it is', async () => {
    const { user, sent } = mount(
      <Pages />,
      {
        ...list([app(github)]),
        [`PATCH ${APPS}/${APP}`]: app(github),
        [`PUT ${APPS}/${APP}/channels/${uuid(900_002)}`]: app(github),
        [`DELETE ${APPS}/${APP}/channels/${CHANNEL}`]: () => new Response(null, { status: 204 }),
      },
      ONE
    )
    const trail = await screen.findByRole('navigation', { name: 'Breadcrumb' })
    expect(within(trail).getByRole('link', { name: 'Apps' })).toHaveAttribute(
      'href',
      '/settings?tab=apps'
    )
    const boxes = () => screen.getByText(/^In GitHub’s webhook, tick/)
    expect(boxes()).toHaveTextContent('tick Pull requests, Workflow runs.')
    await user.click(screen.getByRole('checkbox', { name: 'Deployments' }))
    expect(boxes()).toHaveTextContent('Deployment statuses, Workflow runs (not “Deployments”).')
    await user.click(screen.getByRole('checkbox', { name: 'Deployments' }))
    await user.click(screen.getByRole('checkbox', { name: 'Issues' }))
    expect(screen.getByRole('checkbox', { name: /general/ })).toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: /general/ }))
    expect(screen.getByText(/It can no longer post in general/)).toBeInTheDocument()
    await user.click(await screen.findByRole('checkbox', { name: /secret/ }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByTestId('at')).toHaveTextContent('/settings?tab=apps'))
    expect(sent('PATCH', `${APPS}/${APP}`)).toEqual([
      { name: 'Deploys', mayNotify: false, events: ['pull_requests', 'issues', 'failed_checks'] },
    ])
    expect(sent('PUT', `${APPS}/${APP}/channels/${uuid(900_002)}`)).toHaveLength(1)
    expect(sent('DELETE', `${APPS}/${APP}/channels/${CHANNEL}`)).toHaveLength(1)
  })

  it('stays on the page when a channel is refused, and tries only what is left', async () => {
    let refuse = true
    let held = app()
    const { user, sent } = mount(
      <Pages />,
      {
        [`GET ${APPS}`]: () => Response.json({ items: [held] }),
        [`PATCH ${APPS}/${APP}`]: app(),
        [`PUT ${APPS}/${APP}/channels/${uuid(900_002)}`]: () => {
          held = app({
            channels: [
              ...held.channels,
              { id: uuid(900_002), name: 'secret', kind: 'private', canRemove: true },
            ],
          })
          return Response.json(held)
        },
        [`DELETE ${APPS}/${APP}/channels/${CHANNEL}`]: () => {
          if (!refuse) return new Response(null, { status: 204 })
          refuse = false
          return Response.json({ error: 'Not now', statusCode: 403 }, { status: 403 })
        },
      },
      ONE
    )
    await user.click(await screen.findByRole('checkbox', { name: /general/ }))
    await user.click(await screen.findByRole('checkbox', { name: /secret/ }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Not now')
    await waitFor(() => expect(sent('GET', APPS).length).toBeGreaterThan(1))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByTestId('at')).toHaveTextContent('/settings?tab=apps'))
    expect(sent('PUT', `${APPS}/${APP}/channels/${uuid(900_002)}`)).toHaveLength(1)
  })

  const inPrivate = (canAdd: boolean) => ({
    [`GET ${API}/channels/${CHANNEL}/apps`]: channelAppsSchema.parse({
      items: [],
      canAdd,
      outsidersRead: false,
    }),
  })

  it('R3 offers Delete on an app’s message in a private channel to whoever may add apps there', async () => {
    const view = show({
      props: { kind: 'private' },
      items: [fromApp(1)],
      routes: inPrivate(true),
    })
    const row = (await screen.findByText('message 1')).closest('li') as HTMLElement
    const asked = () =>
      view.fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/apps'))
    expect(asked()).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Delete message' })).not.toBeInTheDocument()
    fireEvent.focus(row)
    expect(await screen.findByRole('button', { name: 'Delete message' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Record as a decision' })).not.toBeInTheDocument()
  })
})
