/** The kit's Chat is off (`src/chat-switch.ts`): an old link opens the not-found page. */
import {
  makeSession,
  makeTenant,
  makeUser,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { SearchTrigger } from '@rocketflare/kit-ui/components/search/SearchTrigger'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from '@/ui/App'

afterEach(() => vi.unstubAllGlobals())

it.each(['/chat', '/chat/00000000-0000-4000-8000-000000000001'])(
  'R8: %s is the not-found page, for a platform admin who owns the workspace',
  async path => {
    const tenant = makeTenant({ role: 'owner' })
    const session = makeSession({
      tenant,
      tenants: [tenant],
      user: makeUser({ isGlobalAdmin: true }),
    })
    stubFetch({ '/auth/session': () => session })
    vi.stubGlobal(
      'WebSocket',
      class {
        send() {}
        close() {}
      }
    )
    window.history.pushState({}, '', path)
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: 'Page not found' }, { timeout: 5000 })
    ).toBeVisible()
  }
)

it('R8: the search box has no "New chat", and does not offer to ask in chat', async () => {
  const tenant = makeTenant({ role: 'owner' })
  stubFetch({ '/api/search': { query: '', groups: [], unanswered: [] } })
  renderWithProviders(<SearchTrigger />, { session: makeSession({ tenant }) })
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Search' }))
  await user.type(await screen.findByRole('combobox', { name: 'Search or ask' }), 'new')
  const options = (await screen.findAllByRole('option')).map(option => option.textContent)
  expect(options).toContain('New direct message')
  expect(options.join()).not.toMatch(/New chat|in chat/)
})
