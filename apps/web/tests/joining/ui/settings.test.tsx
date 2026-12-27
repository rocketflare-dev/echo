/** Workspace settings → who joins without waiting. */
import { renderWithProviders, stubFetch } from '@rocketflare/kit-testkit/integration'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { joiningUi } from '@/joining/ui'
import AutoJoinSection from '@/joining/ui/settings/AutoJoinSection'

const URL = '/api/joining/domain'

function show(domain: string | null) {
  let current = domain
  const fetch = stubFetch({
    [URL]: () => ({ domain: current }),
    [`DELETE ${URL}`]: () => {
      current = null
    },
  })
  renderWithProviders(<AutoJoinSection />)
  return { fetch, user: userEvent.setup() }
}

const stopped = (fetch: ReturnType<typeof stubFetch>) =>
  fetch.mock.calls.some(([, init]) => init?.method === 'DELETE')

afterEach(() => vi.unstubAllGlobals())

describe('people who join automatically', () => {
  it('R9: shows the domain, and stopping it is confirmed first', async () => {
    const { fetch, user } = show('rocketflare.test')
    expect(
      await screen.findByRole('heading', { name: 'People who join automatically' })
    ).toBeVisible()
    await user.click(await screen.findByRole('button', { name: 'Stop' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Nobody loses access. New colleagues will wait for approval.')
    expect(stopped(fetch)).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Stop' }))
    expect(await screen.findByText(/Nobody joins this workspace automatically/)).toBeVisible()
    expect(stopped(fetch)).toBe(true)
  })

  it('R9: with no domain it says so and offers nothing to stop', async () => {
    show(null)
    expect(await screen.findByText(/Nobody joins this workspace automatically/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument()
  })

  it('R9: the section is a settings tab for those who manage the domain only', () => {
    const tabs = (allowed: boolean) =>
      joiningUi.settingsTabs?.({
        can: (action, subject) => allowed && action === 'manage' && subject === 'WorkspaceDomain',
      }) ?? []
    expect(tabs(true).map(t => [t.id, t.group])).toEqual([['joining', 'People and access']])
    expect(tabs(false)).toEqual([])
  })
})
