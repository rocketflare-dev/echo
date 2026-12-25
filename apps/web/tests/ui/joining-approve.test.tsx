/** The approve dialog says what approving will do, and suggests the workspace's name. */

import type { AccessRequest } from '@rocketflare/kit-contracts/identity/access-requests'
import {
  makeSession,
  paged,
  renderWithProviders,
  requestBody,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApproveRequestModal } from '@/ui/pages/admin/ApproveRequestModal'

const ID = '00000000-0000-4000-8000-000000000001'

function show(email: string) {
  const request: AccessRequest = {
    id: ID,
    email,
    userId: null,
    requestedTenantId: null,
    message: null,
    status: 'pending',
    decidedByUserId: null,
    decidedAt: null,
    createdAt: new Date('2026-03-03T12:00:00Z'),
  }
  const fetch = stubFetch({
    '/api/admin/tenants': paged([]),
    [`POST /api/admin/access-requests/${ID}/decide`]: {},
  })
  renderWithProviders(<ApproveRequestModal request={request} onClose={() => {}} />, {
    session: makeSession(),
  })
  return { fetch, user: userEvent.setup() }
}

const newWorkspace = () => screen.findByRole('tab', { name: /^New / })
const name = () => screen.getByRole('textbox', { name: /name/ })

afterEach(() => vi.unstubAllGlobals())

describe('approving a request', () => {
  it('R9: a new workspace for a company address says colleagues will join without waiting', async () => {
    const { user } = show('sam@big-co.test')
    await user.click(await newWorkspace())
    expect(
      screen.getByText(
        'Colleagues at big-co.test will join this workspace without waiting, unless another workspace already has big-co.test.'
      )
    ).toBeVisible()
    expect(name()).toHaveValue('Big Co')
  })

  it('R9: the suggested name stays editable', async () => {
    const { fetch, user } = show('sam@acme.test')
    await user.click(await newWorkspace())
    await user.clear(name())
    await user.type(name(), 'Acme Labs')
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    const key = `POST /api/admin/access-requests/${ID}/decide`
    await waitFor(() =>
      expect(requestBody(fetch, key)).toMatchObject({
        approve: { mode: 'new_org', name: 'Acme Labs' },
      })
    )
  })

  it('R9: a public mailbox is named as one, and the workspace after the person', async () => {
    const { user } = show('sam@gmail.com')
    await user.click(await newWorkspace())
    expect(
      screen.getByText('gmail.com is a public mailbox, so colleagues will each need approval.')
    ).toBeVisible()
    expect(name()).toHaveValue("sam's workspace")
  })

  it('R9: joining an existing workspace stays the default and says only this person joins', async () => {
    show('sam@acme.test')
    expect(await screen.findByText('Only this person joins.')).toBeVisible()
    expect(screen.getByRole('tab', { name: /^Join / })).toHaveClass('tab-active')
  })
})
