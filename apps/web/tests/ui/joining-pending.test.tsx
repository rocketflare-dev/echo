/** The holding page: what a waiting person reads, and being let in without signing out. */

import type { SessionResponse } from '@rocketflare/kit-contracts/identity/auth'
import {
  makeSession,
  makeTenant,
  makeUser,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { focusManager } from '@tanstack/react-query'
import { act, screen } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Pending from '@/ui/pages/Pending'

function session(status: 'pending' | 'rejected' | null): SessionResponse {
  return makeSession({
    user: makeUser({ email: 'sam@newco.test' }),
    tenant: null,
    signupMode: 'approval',
    accessRequest: status && { status },
  })
}

const joined = () => makeSession({ tenant: makeTenant({ name: 'Rocketflare' }) })

let current: SessionResponse
let fetch: ReturnType<typeof stubFetch>

const asked = () => fetch.mock.calls.filter(([url]) => String(url).includes('/auth/session')).length

function show(first: SessionResponse) {
  current = first
  fetch = stubFetch({ '/auth/session': () => current })
  renderWithProviders(
    <Routes>
      <Route path="/pending" element={<Pending />} />
      <Route path="/" element={<p>inside the workspace</p>} />
    </Routes>,
    { route: '/pending' }
  )
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(() => {
  focusManager.setFocused(undefined)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('waiting for approval', () => {
  it('R5: says the request is waiting, and for which address', async () => {
    show(session('pending'))
    expect(await screen.findByRole('heading', { name: 'Your request is waiting' })).toBeVisible()
    expect(screen.getByText('sam@newco.test', { selector: 'strong' })).toBeVisible()
    expect(screen.getByText(/once it's approved/)).toBeVisible()
  })

  it('R5: asks every 30 seconds and lets them in once approved', async () => {
    show(session('pending'))
    await screen.findByRole('heading', { name: 'Your request is waiting' })
    current = joined()
    await wait(30_000)
    expect(await screen.findByText('inside the workspace')).toBeVisible()
  })

  it('R5: stops asking while hidden and asks at once on return', async () => {
    show(session('pending'))
    await screen.findByRole('heading', { name: 'Your request is waiting' })
    act(() => focusManager.setFocused(false))
    const before = asked()
    await wait(120_000)
    expect(asked()).toBe(before)
    current = joined()
    act(() => focusManager.setFocused(true))
    expect(await screen.findByText('inside the workspace')).toBeVisible()
  })

  it('R5: a rejected request says so and is not asked about on a timer', async () => {
    show(session('rejected'))
    await screen.findByRole('heading', { name: "Access wasn't granted" })
    const before = asked()
    await wait(120_000)
    expect(asked()).toBe(before)
  })

  it('R4: someone already in a workspace is not held on this page', async () => {
    show(joined())
    expect(await screen.findByText('inside the workspace')).toBeVisible()
  })

  it('R6: someone removed, with no workspace left, is held here and may only ask', async () => {
    show(session(null))
    expect(await screen.findByRole('heading', { name: 'Request access' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Send request' })).toBeVisible()
    expect(screen.queryByText('inside the workspace')).not.toBeInTheDocument()
  })
})
