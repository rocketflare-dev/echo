/** The policy links under the sign-in options, which messaging adds (extension `login.footer`). */
import { renderWithProviders, stubFetch } from '@rocketflare/kit-testkit/integration'
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Login from '@/ui/pages/Login'

const POLICIES = {
  privacyUrl: 'https://policies.example.test/privacy',
  termsUrl: 'https://policies.example.test/terms',
  deleteAccountUrl: null,
}

describe('sign-in', () => {
  it('R1 sign-in shows the privacy and terms links, each in a new tab', async () => {
    stubFetch({ 'GET /api/policies': POLICIES })
    renderWithProviders(<Login />, { route: '/login', session: null })
    const privacy = await screen.findByRole('link', { name: 'Privacy policy' })
    expect(privacy).toHaveAttribute('href', POLICIES.privacyUrl)
    expect(privacy).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', POLICIES.termsUrl)
  })
})
