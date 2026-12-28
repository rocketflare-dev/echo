/** The phone app and the website link to `/profile?delete=1`, often to someone not yet signed in. */
import { errorResponse, stubFetch } from '@rocketflare/kit-testkit/integration'
import { render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from '@/ui/App'

afterEach(() => vi.unstubAllGlobals())

it('R1 keeps the address that opens account deletion through signing in', async () => {
  stubFetch({ '/auth/session': () => errorResponse(401, 'Not signed in') })
  window.history.pushState({}, '', '/profile?delete=1')
  render(<App />)
  await waitFor(
    () =>
      expect(window.location.pathname + window.location.search).toBe(
        `/login?returnUrl=${encodeURIComponent('/profile?delete=1')}`
      ),
    { timeout: 5000 }
  )
})
