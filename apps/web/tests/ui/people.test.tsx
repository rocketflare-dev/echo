/** Settings → People: the members list. */

import {
  IDS,
  makeSession,
  makeTenant,
  paged,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import People from '@/ui/pages/settings/People'

afterEach(() => vi.unstubAllGlobals())

const member = (userId: string, name: string, more: object = {}) => ({
  userId,
  name,
  email: `${name.split(' ')[0]?.toLowerCase()}@example.test`,
  avatarUrl: null,
  role: 'member',
  source: 'manual',
  joinedAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: null,
  groups: [],
  ...more,
})

const invitation = {
  id: '33333333-3333-4333-8333-333333333333',
  email: 'new@example.test',
  tenantId: IDS.tenant,
  role: 'member',
  status: 'pending',
  invitedByUserId: IDS.user,
  acceptedAt: null,
  revokedAt: null,
  invitedByName: 'Olive Owner',
  expiresAt: '2027-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
}

async function open(more: object = {}) {
  const tenant = makeTenant({ role: 'owner' })
  stubFetch({
    '/api/members': paged([
      member(IDS.user, 'Olive Owner', { role: 'owner' }),
      member(IDS.otherUser, 'Sam Member', { avatarUrl: '/sam.png', ...more }),
    ]),
    '/api/invitations': paged([invitation]),
  })
  const view = renderWithProviders(<People />, {
    session: makeSession({ tenant, tenants: [tenant] }),
  })
  await screen.findByText('Sam Member')
  await screen.findByText(invitation.email)
  return view
}

describe('the members list', () => {
  it('R6 each person has their picture, or their initials', async () => {
    const view = await open()
    expect(view.container.querySelector('img[src="/sam.png"]')).not.toBeNull()
    expect(view.container.querySelectorAll('.person-avatar')).toHaveLength(2)
  })

  it('R6 there is no Groups column until somebody has a group', async () => {
    await open()
    expect(screen.queryByRole('columnheader', { name: 'Groups' })).toBeNull()
  })

  it('R6 and there is one when somebody does', async () => {
    await open({
      groups: [{ id: IDS.tenant, name: 'Kitchen', typeName: 'Team' }],
    })
    expect(screen.getByRole('columnheader', { name: 'Groups' })).toBeInTheDocument()
    expect(screen.getByText('Kitchen')).toBeInTheDocument()
  })

  it('R6 the actions are buttons named for the person they act on', async () => {
    await open()
    for (const name of [
      'Edit groups for Sam Member',
      'Remove Sam Member',
      'Resend to new@example.test',
      'Revoke the invitation for new@example.test',
    ]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
    expect(screen.getByRole('combobox', { name: 'Role for Sam Member' })).toHaveClass('w-auto')
  })

  it('R6 on a phone each person is stacked, with the dates still labelled', async () => {
    await open()
    const row = screen.getByText('Sam Member').closest('tr') as HTMLElement
    expect(row.closest('table')).toHaveClass('people-table')
    expect(within(row).getByText('Never', { exact: false })).toHaveAttribute(
      'data-label',
      'Last sign-in'
    )
  })
})
