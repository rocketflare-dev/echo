/** The panel's Flings row (`fling`'s `nav.hidden`). */
import {
  makeSession,
  makeTenant,
  renderWithProviders,
  rulesFor,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import Layout from '@rocketflare/kit-ui/components/shell/Layout'
import { FLING_ICON } from '@rocketflare/shared/fling/icon'
import type { FlingStatus } from '@rocketflare/shared/fling/index'
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EchoPanel } from '@/ui/shell/EchoPanel'

const status = (patch: Partial<FlingStatus> = {}): FlingStatus => ({
  state: 'connected',
  address: 'https://fling.example.com',
  sitesDomain: 'flings.example.com',
  can: { list: true, open: true, updates: true },
  ...patch,
})

const asked = (fetchMock: ReturnType<typeof stubFetch>, path: string) =>
  fetchMock.mock.calls.filter(
    ([input]) => new URL(String(input), 'http://localhost').pathname === path
  )

afterEach(() => vi.unstubAllGlobals())

describe('the panel', () => {
  function panel(me: FlingStatus, role: 'owner' | 'member' | 'guest' = 'member') {
    const fetchMock = stubFetch({
      '/api/fling/me': me,
      '/api/messaging/channels': { items: [] },
    })
    renderWithProviders(
      <Layout workspace navPanel={drawer => <EchoPanel drawer={drawer} />}>
        <p>Page</p>
      </Layout>,
      {
        route: '/home',
        session: makeSession({
          tenant: makeTenant({ role: role as 'member' }),
          permissions: rulesFor(role as 'member'),
        }),
      }
    )
    return fetchMock
  }
  const names = () =>
    within(screen.getByRole('navigation', { name: 'Main' }))
      .getAllByRole('link')
      .map(link => link.textContent)

  it('R4. has a Flings row after Knowledge, asking once', async () => {
    const fetchMock = panel(status())
    const row = await screen.findByRole('link', { name: 'Flings' })
    expect(row.querySelector('img')).toHaveAttribute('src', FLING_ICON)
    expect(names().indexOf('Flings')).toBe(names().indexOf('Knowledge') + 1)
    expect(asked(fetchMock, '/api/fling/me')).toHaveLength(1)
  })

  it('R4. has no row while the workspace has no Fling', async () => {
    const fetchMock = panel(status({ state: 'off', address: null }), 'owner')
    await screen.findByRole('link', { name: 'Knowledge' })
    await waitFor(() => expect(asked(fetchMock, '/api/fling/me')).toHaveLength(1))
    expect(screen.queryByRole('link', { name: 'Flings' })).toBeNull()
  })

  it('R4. gives a guest no row, and asks nothing for them', async () => {
    const fetchMock = panel(status(), 'guest')
    await screen.findByRole('navigation', { name: 'Main' })
    expect(screen.queryByRole('link', { name: 'Flings' })).toBeNull()
    expect(asked(fetchMock, '/api/fling/me')).toHaveLength(0)
  })
})
