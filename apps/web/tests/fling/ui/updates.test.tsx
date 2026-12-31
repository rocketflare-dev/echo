/** "Post updates" on a fling's page, over a fake of the routes. Who may do what is the server's to prove. */
import {
  errorResponse,
  type RouteTable,
  renderWithProviders,
  requestBody,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { FlingUpdates } from '@rocketflare/shared/fling/index'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FlingPage from '@/fling/ui/FlingPage'
import { channel, uuid } from '../../messaging/ui/harness'

const UPDATES = '/api/fling/sites/pitch/updates'
const APP = uuid(800_001)

const item: FlingUpdates['items'][number] = {
  appId: APP,
  channels: [{ id: uuid(900_001), name: 'general' }],
  events: ['publishes'],
  canRemove: true,
  stopped: true,
}

function show(updates: FlingUpdates, routes: RouteTable = {}) {
  const fetchMock = stubFetch({
    '/api/fling/me': {
      state: 'connected',
      address: 'https://fling.example.com',
      sitesDomain: 'flings.example.com',
      can: { list: true, open: true, updates: true },
    },
    '/api/fling/sites/pitch': {
      name: 'pitch',
      title: 'The pitch',
      url: 'https://pitch.flings.example.com/',
      reviewUrl: null,
      path: '/',
      review: false,
      access: 'private',
      publishedAt: '2026-01-01T10:00:00Z',
      publishedBy: null,
      thumbnailAt: null,
    },
    [`GET ${UPDATES}`]: updates,
    // A member's channels: one private one they manage, and public ones, which only owners and admins add to.
    'GET /api/messaging/channels': {
      items: [
        channel(),
        channel({ id: uuid(900_002), name: 'ours', kind: 'private', canRemoveMembers: true }),
        channel({ id: uuid(900_003), name: 'theirs', kind: 'private', canRemoveMembers: false }),
      ],
    },
    'GET /api/messaging/channels/browse': {
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    },
    ...routes,
  })
  renderWithProviders(
    <Routes>
      <Route path="/flings/:name" element={<FlingPage />} />
    </Routes>,
    { route: '/flings/pitch' }
  )
  return { fetchMock, user: userEvent.setup() }
}

const open = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(await screen.findByRole('button', { name: 'Post updates' }))

afterEach(() => vi.unstubAllGlobals())

describe('a fling’s updates', () => {
  it('R5. adds them to a channel you may add an app to, after saying who will see them', async () => {
    const { user, fetchMock } = show(
      { canAdd: true, items: [] },
      { [`POST ${UPDATES}`]: { canAdd: true, items: [{ ...item, stopped: false }] } }
    )
    await open(user)
    const ours = await screen.findByRole('checkbox', { name: /ours/ })
    expect(screen.queryByRole('checkbox', { name: /general|theirs/ })).toBeNull()
    expect(screen.getByText(/whether or not they can open the fling/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Answers to forms' })).not.toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByText('Choose a channel')).toBeInTheDocument()
    await user.click(ours)
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('button', { name: 'Remove from general' })).toBeInTheDocument()
    expect(requestBody(fetchMock, `POST ${UPDATES}`)).toEqual({
      channelId: uuid(900_002),
      events: ['publishes', 'comments'],
    })
  })

  it('R5. says where they go and that they stopped, and removes them', async () => {
    const { user } = show(
      { canAdd: true, items: [item] },
      { [`DELETE ${UPDATES}/${APP}`]: { canAdd: true, items: [] } }
    )
    await open(user)
    expect(screen.getByText(/^Stopped:/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove from general' }))
    await waitFor(() => expect(screen.queryByText('Posting now')).toBeNull())
  })

  it('R5. offers nothing to someone who does not own the fling', async () => {
    const { fetchMock } = show({ canAdd: false, items: [] })
    await screen.findByTitle('The pitch')
    await waitFor(() => expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(UPDATES))
    expect(screen.queryByRole('button', { name: 'Post updates' })).toBeNull()
  })

  it('R5. says so when there is no channel you may use', async () => {
    const { user } = show(
      { canAdd: true, items: [] },
      { 'GET /api/messaging/channels': { items: [channel()] } }
    )
    await open(user)
    expect(await screen.findByText(/no channel you may add this to/)).toBeInTheDocument()
  })

  it('R5. shows a refusal in the server’s words', async () => {
    const { user } = show(
      { canAdd: true, items: [] },
      {
        [`POST ${UPDATES}`]: () =>
          errorResponse(409, 'This fling has too many webhooks.', 'fling_webhooks_full'),
      }
    )
    await open(user)
    await user.click(await screen.findByRole('checkbox', { name: /ours/ }))
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This fling has too many webhooks.')
  })
})
