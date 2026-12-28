/** Deleting one's own account, from the account page, against a fake of the two routes. */
import {
  errorResponse,
  jsonResponse,
  makeSession,
  makeTenant,
  renderWithProviders,
  requestBody,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { AccountDeletion } from '@rocketflare/shared/delete-account/index'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { messagingUi } from '@/messaging/ui'
import AccountDeletedPage from '@/messaging/ui/account/AccountDeletedPage'
import { DeleteAccountSection } from '@/messaging/ui/account/DeleteAccountSection'
import { uuid } from './harness'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

const plan = (patch: Partial<AccountDeletion> = {}): AccountDeletion => ({
  refused: null,
  handOver: [],
  alone: [],
  leaves: [{ id: uuid(1), name: 'Acme' }],
  ...patch,
})

/** Stands in for the full page load, which jsdom cannot make. */
function leaving() {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  return assign
}

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{pathname + search}</output>
}
const where = () => screen.getByTestId('where').textContent

function show({
  route = '/profile?delete=1',
  deletion = plan() as AccountDeletion | (() => Response | AccountDeletion),
  remove = () => new Response(null, { status: 202 }) as Response,
} = {}) {
  const fetchMock = stubFetch({
    'GET /api/me/deletion': deletion,
    'DELETE /api/me': remove,
  })
  renderWithProviders(
    <>
      <Routes>
        <Route path="/profile" element={<DeleteAccountSection />} />
      </Routes>
      <Where />
    </>,
    { route, session: { ...makeSession(), tenant: makeTenant({ role: 'member' }) } }
  )
  return { fetchMock, user: userEvent.setup() }
}

const dialog = () => screen.findByRole('dialog', { name: 'Delete your account' })
const confirm = () => screen.getByRole('button', { name: 'Delete my account' })
const field = () => screen.findByRole('textbox', { name: /Type DELETE/ })

describe('deleting your account', () => {
  it('R1 is offered on the account page, last in its nav', () => {
    const added = messagingUi.extensions?.['account.sections'] as {
      id: string
      panels: unknown[]
    }[]
    expect(added.at(-1)).toMatchObject({ id: 'delete', panels: [DeleteAccountSection] })
  })

  it('R1 opens from the button, and closing takes it out of the address', async () => {
    const { user } = show({ route: '/profile' })
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Delete your account' }))
    await dialog()
    expect(where()).toBe('/profile?delete=1')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(where()).toBe('/profile')
  })

  it('R1 says what happens, and names the workspaces deleted with the account', async () => {
    show({ deletion: plan({ alone: [{ id: uuid(2), name: 'Just me' }] }) })
    const box = await dialog()
    await within(box).findByText('You will leave:')
    expect(box).toHaveTextContent('Acme')
    expect(box).toHaveTextContent(/will be deleted entirely.*only person in them:.*Just me/)
    expect(box).toHaveTextContent('What you wrote to others stays, with no name')
    expect(box).toHaveTextContent('at once and cannot be undone')
  })

  it('R1 waits for the word DELETE', async () => {
    const { user } = show()
    const input = await field()
    expect(confirm()).toBeDisabled()
    await user.type(input, 'delete')
    expect(confirm()).toBeDisabled()
    await user.clear(input)
    await user.type(input, 'DELETE')
    expect(confirm()).toBeEnabled()
  })

  it.each([false, true])(
    'R1 deletes, forgets what this browser kept and says so (messages too: %s)',
    async everything => {
      const gone = leaving()
      const unsubscribe = vi.fn(async () => true)
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          getRegistration: async () => ({
            pushManager: { getSubscription: async () => ({ unsubscribe }) },
          }),
        },
      })
      localStorage.setItem('echo.push', 'on')
      localStorage.setItem('theme', 'dark')
      const { user, fetchMock } = show()
      await user.type(await field(), 'DELETE')
      if (everything)
        await user.click(
          screen.getByRole('checkbox', { name: 'Also delete my messages and files' })
        )
      await user.click(confirm())
      await waitFor(() => expect(gone).toHaveBeenCalledWith('/account-deleted'))
      expect(requestBody(fetchMock, 'DELETE /api/me')).toEqual({
        confirm: 'DELETE',
        deleteMessages: everything,
      })
      expect(unsubscribe).toHaveBeenCalled()
      expect(localStorage.getItem('echo.push')).toBeNull()
      expect(localStorage.getItem('theme')).toBe('dark')
    }
  )

  it('R1 lists the workspaces needing another owner, with the way to their People page', async () => {
    show({
      deletion: plan({
        refused: 'hand_over_first',
        handOver: [{ id: uuid(3), name: 'Globex' }],
      }),
    })
    const link = await screen.findByRole('link', { name: 'Choose another owner in Globex' })
    expect(link).toHaveAttribute('href', `/open/${uuid(3)}?to=%2Fsettings%3Ftab%3Dpeople`)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull()
  })

  it('R1 tells a platform admin who must act first', async () => {
    show({ deletion: plan({ refused: 'platform_admin' }) })
    expect(await screen.findByText(/Another platform admin must remove that right/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull()
  })

  it('R1 shows a refusal that came up while the dialog was open', async () => {
    let now = plan()
    const { user } = show({
      deletion: () => jsonResponse(now),
      remove: () => {
        now = plan({ refused: 'hand_over_first', handOver: [{ id: uuid(3), name: 'Globex' }] })
        return errorResponse(409, 'Another owner is needed', 'hand_over_first')
      },
    })
    await user.type(await field(), 'DELETE')
    await user.click(confirm())
    await screen.findByRole('link', { name: 'Choose another owner in Globex' })
  })

  it('R1 says so when the server could not do it, and stays', async () => {
    const gone = leaving()
    const { user } = show({ remove: () => errorResponse(500, 'Something went wrong') })
    await user.type(await field(), 'DELETE')
    await user.click(confirm())
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong')
    expect(gone).not.toHaveBeenCalled()
    expect(confirm()).toBeEnabled()
  })

  it('R1 ends on a page that says they are signed out', () => {
    renderWithProviders(<AccountDeletedPage />, { route: '/account-deleted', session: null })
    expect(screen.getByRole('status')).toHaveTextContent(
      'You have been signed out everywhere. The rest takes a few minutes.'
    )
  })
})
