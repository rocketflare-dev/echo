/** The account page's sections (`ui/pages/Profile.tsx`), and the links that open one. */
import {
  makeSession,
  makeTenant,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { useMyConnections } from '@rocketflare/kit-ui/hooks/useMyConnections'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import MyConnections from '@/ui/pages/MyConnections'
import Profile from '@/ui/pages/Profile'

vi.mock('@rocketflare/kit-ui/hooks/useMyConnections', async original => {
  const real = await original<typeof import('@rocketflare/kit-ui/hooks/useMyConnections')>()
  return { ...real, useMyConnections: vi.fn(real.useMyConnections) }
})

afterEach(() => vi.unstubAllGlobals())

const show = (route: string) => {
  stubFetch({
    'GET /api/me/deletion': { refused: null, handOver: [], alone: [], leaving: [] },
    'GET /api/policies': { privacyUrl: null, termsUrl: null, deleteAccountUrl: null },
    'GET /api/messaging/blocks': { items: [] },
    'GET /api/messaging/echo-always': { items: [] },
  })
  renderWithProviders(<Profile />, {
    route,
    session: { ...makeSession(), tenant: makeTenant({ role: 'member' }) },
  })
}

it('opens on the profile, and moves between sections', async () => {
  show('/profile')
  const nav = await screen.findByRole('navigation', { name: 'Account sections' })
  const names = within(nav)
    .getAllByRole('tab')
    .map(tab => tab.textContent)
  expect(names).toEqual([
    'Profile',
    'Sign-in and security',
    'Notifications',
    'Privacy',
    'Delete account',
  ])
  expect(screen.getByRole('button', { name: 'Upload photo' })).toBeInTheDocument()
  await userEvent.click(within(nav).getByRole('tab', { name: 'Privacy' }))
  expect(await screen.findByText("People you've blocked")).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Upload photo' })).not.toBeInTheDocument()
})

it('the phone app’s and website’s link opens deletion, and closing stays in its section', async () => {
  show('/profile?delete=1')
  const box = await screen.findByRole('dialog', { name: 'Delete your account' })
  await userEvent.click(within(box).getAllByRole('button', { name: /Cancel|Close/ })[0] as Element)
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.getByRole('tab', { name: 'Delete account' })).toHaveAttribute(
    'aria-selected',
    'true'
  )
})

it('lists the services a person may connect, and /my-connections leads to one', async () => {
  vi.mocked(useMyConnections).mockReturnValue({
    items: [
      {
        id: 'service-google',
        kind: 'service',
        title: 'Google',
        iconUrl: null,
        refId: 'google',
        attention: true,
      },
    ],
    isLoading: false,
    landing: 'service-google',
  })
  stubFetch({})
  renderWithProviders(
    <Routes>
      <Route path="/my-connections" element={<MyConnections />} />
      <Route path="/profile" element={<Profile />} />
    </Routes>,
    {
      route: '/my-connections?error=access_denied',
      session: makeSession({ tenant: makeTenant({ role: 'owner' }), features: ['integrations'] }),
    }
  )
  expect(await screen.findByRole('tab', { name: /Google/ })).toHaveAttribute(
    'aria-selected',
    'true'
  )
})
