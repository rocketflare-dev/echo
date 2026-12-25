/** The kit's Chat is off (`src/chat-switch.ts`): an old link opens the not-found page. */
import { makeSession, makeTenant, makeUser, stubFetch } from '@rocketflare/kit-testkit/integration'
import { render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { globalSearchUi } from '@/plugins/global-search/ui'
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

it('R8: the command palette has no "New chat"', () => {
  const commands = globalSearchUi.extensions['global-search.commands']
  expect(commands.length).toBeGreaterThan(0)
  expect(commands.map(c => c.to)).not.toContain('/chat')
})
