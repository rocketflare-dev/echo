/** Admin → one user → Delete this account, against a fake of its routes. */
import {
  errorResponse,
  makeSession,
  renderWithProviders,
  requestBody,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { AccountDeletion } from '@rocketflare/shared/delete-account/index'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import UserDetail from '@/ui/pages/admin/UserDetail'

afterEach(() => vi.unstubAllGlobals())

const ID = '33333333-3333-4333-8333-333333333333'
const WORKSPACE = { id: '22222222-2222-4222-8222-222222222222', name: 'Acme' }
const EMAIL = 'ann@acme.test'

function show({
  plan = {},
  blockedSource = null as string | null,
  remove = () => new Response(null, { status: 202 }) as Response,
}: {
  plan?: Partial<AccountDeletion>
  blockedSource?: string | null
  remove?: () => Response
} = {}) {
  const fetchMock = stubFetch({
    [`GET /api/admin/users/${ID}`]: {
      id: ID,
      email: EMAIL,
      name: 'Ann',
      avatarUrl: null,
      isGlobalAdmin: false,
      blockedAt: blockedSource ? '2026-12-30T10:00:00.000Z' : null,
      blockedSource,
      createdAt: '2026-01-01T10:00:00.000Z',
      lastLoginAt: null,
      emailVerifiedAt: null,
      tenantCount: 0,
      memberships: [],
      providers: [],
    },
    [`GET /api/admin/users/${ID}/deletion`]: {
      refused: null,
      handOver: [],
      alone: [],
      leaves: [WORKSPACE],
      ...plan,
    },
    [`DELETE /api/admin/users/${ID}`]: remove,
  })
  renderWithProviders(
    <Routes>
      <Route path="/admin/users/:id" element={<UserDetail />} />
    </Routes>,
    { route: `/admin/users/${ID}`, session: makeSession() }
  )
  return { fetchMock, user: userEvent.setup() }
}
const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: 'Delete this account' }))
  return screen.findByRole('dialog', { name: "Delete Ann's account" })
}
const confirm = () => screen.getAllByRole('button', { name: 'Delete this account' }).at(-1)

describe('deleting an account for somebody who asked', () => {
  it('waits for their address, and sends the choice about messages', async () => {
    const { fetchMock, user } = show()
    const box = await open(user)
    await screen.findByText('They will leave:')
    expect(box).toHaveTextContent('Acme')
    const field = screen.getByRole('textbox', { name: /to confirm/ })
    await user.type(field, 'ben@acme.test')
    expect(confirm()).toBeDisabled()
    await user.clear(field)
    await user.type(field, EMAIL)
    await user.click(screen.getByRole('checkbox', { name: /Also delete their messages/ }))
    await user.click(confirm() as HTMLElement)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(requestBody(fetchMock, `DELETE /api/admin/users/${ID}`)).toEqual({
      email: EMAIL,
      deleteMessages: true,
    })
  })

  it('names the workspaces that need another owner, and offers no deletion', async () => {
    const { user } = show({ plan: { refused: 'hand_over_first', handOver: [WORKSPACE] } })
    const box = await open(user)
    await screen.findByText(/only owner/)
    expect(box).toHaveTextContent('Acme')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('says why the server refused', async () => {
    const { user } = show({ remove: () => errorResponse(400, 'That is not this address') })
    await open(user)
    await user.type(await screen.findByRole('textbox', { name: /to confirm/ }), EMAIL)
    await user.click(confirm() as HTMLElement)
    expect(await screen.findByRole('alert')).toHaveTextContent('That is not this address')
  })

  it('offers nothing for an account already going', async () => {
    show({ blockedSource: 'account_deletion:messages' })
    await screen.findByText('account being deleted')
    expect(screen.queryByRole('button', { name: /Unblock|Delete/ })).toBeNull()
  })
})
