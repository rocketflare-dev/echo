/**
 * A channel's settings page and picture, over a fake of the server. Who may do what is the server's to
 * prove; here, that the page follows what it says.
 */
import { jsonResponse } from '@rocketflare/kit-testkit/integration'
import {
  CHANNEL_PICTURE_MAX_BYTES,
  CHANNEL_PICTURE_TARGET,
  type ChannelSettings,
  channelPictureUrl,
} from '@rocketflare/shared/channel-settings/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import { channelKeys } from '@rocketflare/shared/messaging/query-keys'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API, BASE, CHANNEL, show, uuid } from './harness'

const PICTURE = channelPictureUrl(CHANNEL, uuid(1))
const SETTINGS = `/channels/${CHANNEL}/settings`

const settings = (patch: Partial<ChannelSettings> = {}): ChannelSettings => ({
  id: CHANNEL,
  name: 'general',
  echoContext: '',
  isStarting: false,
  pictureUrl: null,
  canEdit: true,
  canChangePicture: true,
  canSetStarting: true,
  ...patch,
})

function open(patch: Partial<ChannelSettings> = {}, props: Partial<Channel> = {}, routes = {}) {
  const server = { settings: settings(patch) }
  const view = show({
    route: SETTINGS,
    props,
    routes: {
      [`GET ${BASE}/settings`]: () => jsonResponse(server.settings),
      [`PATCH ${BASE}`]: (init?: RequestInit) => {
        server.settings = { ...server.settings, ...JSON.parse(String(init?.body)) }
        return jsonResponse(server.settings)
      },
      ...routes,
    },
  })
  const patched = () => view.sent('PATCH', BASE).map(call => JSON.parse(String(call[1]?.body)))
  return { ...view, server, patched }
}

const nameField = () => screen.findByRole('textbox', { name: 'Name' })
const about = () => screen.getByRole('textbox', { name: /should know about this channel/ })
const starting = () => screen.queryByRole('checkbox', { name: 'Starting channel' })
const save = () => screen.getByRole('button', { name: 'Save changes' })
const row = () => screen.findByRole('group', { name: 'Your conversations' })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the settings page', () => {
  it('R2 opens from the header of a public channel, and has a way back', async () => {
    const { user } = show({ routes: { [`GET ${BASE}/settings`]: settings() } })
    await user.click(await screen.findByRole('link', { name: 'Settings' }))
    expect(screen.getByTestId('location')).toHaveTextContent(SETTINGS)
    expect(await nameField()).toHaveValue('general')
    // The list still shows which channel this is.
    expect(within(await row()).getByRole('link', { name: /general/ })).toHaveAttribute(
      'aria-current',
      'page'
    )
    await user.click(screen.getByRole('link', { name: 'Back to channel' }))
    expect(screen.getByTestId('location').textContent).toBe(`/channels/${CHANNEL}`)
  })

  it('R2 is offered for a private channel, and to someone reading a public one they have not joined', async () => {
    show({ props: { kind: 'private' } })
    expect(await screen.findByRole('link', { name: 'Settings' })).toHaveAttribute('href', SETTINGS)
  })

  it('R2 is offered before joining', async () => {
    show({ props: { isMember: false } })
    expect(await screen.findByRole('link', { name: 'Settings' })).toBeInTheDocument()
  })

  it('R2 is not there for a direct message', async () => {
    const dm = { kind: 'dm' as const, name: null }
    const view = show({ props: dm })
    await screen.findByRole('button', { name: 'Members' })
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
    view.unmount()

    const { sent } = show({ route: SETTINGS, props: dm })
    expect(await screen.findByText('There is nothing here')).toBeInTheDocument()
    expect(sent('GET', `${BASE}/settings`)).toHaveLength(0)
  })

  it('R2 a channel that may not be read is not there', async () => {
    show({
      route: SETTINGS,
      routes: {
        [`GET ${BASE}/settings`]: () =>
          jsonResponse({ error: 'Channel not found', statusCode: 404 }, 404),
      },
    })
    expect(await screen.findByText('There is nothing here')).toBeInTheDocument()
  })

  it('R2 saves only what changed, and says so', async () => {
    const { user, patched } = open({ echoContext: 'About the launch' })
    await nameField()
    expect(save()).toBeDisabled()
    await user.clear(about())
    await user.type(about(), 'Our releases')
    await user.click(save())
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(patched()).toEqual([{ echoContext: 'Our releases' }])
    expect(about()).toHaveValue('Our releases')
    expect(save()).toBeDisabled()
  })

  it('R2 a new title is read again by the list', async () => {
    const { user, patched, sent } = open()
    await user.clear(await nameField())
    await user.type(await nameField(), 'Big News')
    const before = sent('GET', `${API}/channels`).length
    await user.click(save())
    await screen.findByText('Saved.')
    expect(patched()).toEqual([{ name: 'big-news' }])
    expect(await nameField()).toHaveValue('big-news')
    await waitFor(() => expect(sent('GET', `${API}/channels`).length).toBeGreaterThan(before))
  })

  it('R2 an empty name is refused with no request', async () => {
    const { user, patched } = open()
    await user.clear(await nameField())
    await user.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent('Give the channel a name')
    expect(patched()).toEqual([])
  })

  it('R2 a taken name is said beside the name', async () => {
    const taken = 'A public channel with this name already exists'
    const { user } = open(
      {},
      {},
      {
        [`PATCH ${BASE}`]: () =>
          jsonResponse({ error: taken, statusCode: 409, code: 'channel_name_taken' }, 409),
      }
    )
    await user.type(await nameField(), '-two')
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent(taken)
    expect(await nameField()).toHaveAccessibleDescription(taken)
    expect(await nameField()).toHaveValue('general-two')
  })

  it('R2 is read-only for someone who may not change it, and says who can', async () => {
    open({
      canEdit: false,
      canChangePicture: false,
      canSetStarting: false,
      echoContext: 'About the launch',
    })
    expect(await nameField()).toHaveAttribute('readonly')
    expect(about()).toHaveAttribute('readonly')
    expect(about()).toHaveValue('About the launch')
    expect(starting()).toBeDisabled()
    expect(screen.getByText(/created this channel, or a workspace owner/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Choose picture' })).not.toBeInTheDocument()
  })

  it('R3 an owner in a private channel may change its picture alone', async () => {
    open({ canEdit: false, canSetStarting: false })
    expect(await nameField()).toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Choose picture' })).toBeInTheDocument()
    expect(screen.getByText(/you can change the picture/)).toBeInTheDocument()
  })

  it('R2 leaves Echo out where Ask Echo is off', async () => {
    show({
      route: SETTINGS,
      routes: { [`GET ${BASE}/settings`]: settings() },
      session: { domains: ['messaging'] },
    })
    await nameField()
    expect(screen.queryByRole('textbox', { name: /should know/ })).not.toBeInTheDocument()
  })

  it('R2 keeps what is being typed when the settings are read again', async () => {
    const view = open()
    await view.user.type(await nameField(), '-draft')
    view.server.settings = settings({ name: 'renamed', echoContext: 'From someone else' })
    await act(() => view.queryClient.invalidateQueries({ queryKey: channelKeys.all }))
    await waitFor(() => expect(about()).toHaveValue('From someone else'))
    expect(await nameField()).toHaveValue('general-draft')
    await view.user.click(save())
    await screen.findByText('Saved.')
    expect(view.patched()).toEqual([{ name: 'general-draft' }])
  })

  it('R1 an owner or admin makes a public channel a starting channel', async () => {
    const { user, patched } = open()
    await nameField()
    expect(screen.getByText(/People already here are not added/)).toBeInTheDocument()
    await user.click(starting() as HTMLElement)
    await user.click(save())
    await screen.findByText('Saved.')
    expect(patched()).toEqual([{ isStarting: true }])
    expect(starting()).toBeChecked()
  })

  it('R1 someone else sees it and cannot turn it, and is told who can', async () => {
    open({ canSetStarting: false, isStarting: true })
    await nameField()
    expect(starting()).toBeChecked()
    expect(starting()).toBeDisabled()
    expect(screen.getByText(/Only workspace owners and admins/)).toBeInTheDocument()
  })

  it('R1 a private channel has no starting toggle', async () => {
    open({ canSetStarting: false }, { kind: 'private' })
    await nameField()
    expect(starting()).not.toBeInTheDocument()
  })
})

describe('the picture', () => {
  const file = (type: string, size = 1000) => {
    const made = new File(['x'], 'pic', { type })
    Object.defineProperty(made, 'size', { value: size })
    return made
  }
  const choose = (chosen: File) =>
    fireEvent.change(screen.getByTestId('picture-input'), { target: { files: [chosen] } })

  it('R3 a picture too large or of the wrong type is refused with no request', async () => {
    const { fetchMock } = open()
    await nameField()
    const before = fetchMock.mock.calls.length
    choose(file('image/svg+xml'))
    expect(screen.getByRole('alert')).toHaveTextContent('PNG, JPEG, GIF or WebP')
    choose(file('image/png', CHANNEL_PICTURE_MAX_BYTES + 1))
    expect(screen.getByRole('alert')).toHaveTextContent('5 MB or less')
    expect(fetchMock.mock.calls).toHaveLength(before)
  })

  it('R3 is uploaded through the kit, shown, and removed', async () => {
    const view = open(
      {},
      {},
      {
        [`DELETE ${BASE}/picture`]: () => {
          view.server.settings = settings()
          return new Response(null, { status: 204 })
        },
      }
    )
    await nameField()
    const asked: unknown[] = []
    const inner = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), 'http://localhost').pathname
      if (path === '/api/uploads') {
        asked.push(JSON.parse(String(init?.body)))
        return jsonResponse(
          {
            uploadId: uuid(2),
            method: 'PUT',
            url: 'http://localhost/store/1',
            headers: {},
            expiresAt: new Date(Date.now() + 60_000),
          },
          201
        )
      }
      if (path === '/store/1') return new Response(null, { status: 200 })
      if (path === `/api/uploads/${uuid(2)}/confirm`) {
        view.server.settings = settings({ pictureUrl: PICTURE })
        return jsonResponse({ pictureUrl: PICTURE }, 201)
      }
      return inner(input, init)
    })

    choose(file('image/png'))
    expect(await screen.findByRole('img', { name: 'Current channel' })).toHaveAttribute(
      'src',
      PICTURE
    )
    expect(asked[0]).toMatchObject({
      target: CHANNEL_PICTURE_TARGET,
      fields: { channelId: CHANNEL },
    })
    expect(screen.getByRole('button', { name: 'Replace picture' })).toBeInTheDocument()

    await view.user.click(screen.getByRole('button', { name: 'Remove picture' }))
    expect(await screen.findByText('No picture.')).toBeInTheDocument()
    expect(view.sent('DELETE', `${BASE}/picture`)).toHaveLength(1)
  })

  it('R3 stands for the # in the list and the header, and the # returns if it does not load', async () => {
    show({ props: { pictureUrl: PICTURE } })
    await screen.findByRole('heading', { name: 'general' })
    const icons = within(await row()).getAllByRole('img', { name: 'Public channel' })
    const image = icons[0]?.querySelector('img') as HTMLImageElement
    expect(image).toHaveAttribute('src', PICTURE)
    expect(document.querySelectorAll(`img[src="${PICTURE}"]`)).toHaveLength(2)
    expect(icons[0]?.querySelector('svg')).toBeNull()
    fireEvent.error(image)
    expect(icons[0]?.querySelector('img')).toBeNull()
    expect(icons[0]?.querySelector('svg')).not.toBeNull()
  })

  it('R3 a private channel keeps its lock on the picture', async () => {
    show({ props: { kind: 'private', pictureUrl: PICTURE } })
    const icon = await within(await row()).findByRole('img', { name: 'Private channel' })
    expect(icon.querySelector('img')).toHaveAttribute('src', PICTURE)
    expect(icon.querySelector('svg')).not.toBeNull()
  })
})
