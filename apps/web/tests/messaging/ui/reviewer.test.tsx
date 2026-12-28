/** The sign-in page after a link is asked for: the store reviewer's password form, or "Check your email". */
import {
  errorResponse,
  jsonResponse,
  renderWithProviders,
  requestBody,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { messagingUi } from '@/messaging/ui'
import { PasswordInstead } from '@/messaging/ui/reviewer/PasswordInstead'

const URL = '/api/hooks/messaging/reviewer'
const EMAIL = 'reviewer@example.test'

function show(routes: Parameters<typeof stubFetch>[0]) {
  const fetchMock = stubFetch(routes)
  const onSignedIn = vi.fn()
  const onReset = vi.fn()
  renderWithProviders(
    <PasswordInstead
      email={EMAIL}
      returnUrl="/auth/native"
      onReset={onReset}
      onSignedIn={onSignedIn}
    >
      <p>Check your email</p>
    </PasswordInstead>
  )
  return { fetchMock, onSignedIn, onReset, user: userEvent.setup() }
}

describe('after a sign-in link is asked for', () => {
  it.each([
    ['any other address', () => jsonResponse({ password: false })],
    ['a failed question', () => errorResponse(500, 'No')],
  ])('R1 shows the page’s own card for %s', async (_, answer) => {
    show({ [`POST ${URL}`]: answer })
    expect(await screen.findByText('Check your email')).toBeInTheDocument()
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  })

  it('R1 asks the reviewer for the password, says when it is wrong, then goes on', async () => {
    let right = false
    const { fetchMock, onSignedIn, user } = show({
      [`POST ${URL}`]: { password: true },
      [`POST ${URL}/sign-in`]: () =>
        right
          ? jsonResponse({ location: '/auth/native' })
          : errorResponse(401, 'That password is not right', 'wrong_password'),
    })
    await user.type(await screen.findByLabelText('Password'), 'a guess{Enter}')
    expect(await screen.findByText('That password is not right')).toBeInTheDocument()
    expect(screen.queryByText('Check your email')).not.toBeInTheDocument()
    expect(onSignedIn).not.toHaveBeenCalled()
    right = true
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await vi.waitFor(() => expect(onSignedIn).toHaveBeenCalledWith('/auth/native'))
    expect(requestBody(fetchMock, `POST ${URL}/sign-in`)).toEqual({
      email: EMAIL,
      password: 'a guess',
      redirectTo: '/auth/native',
    })
  })

  it('is what the sign-in page is given', () => {
    expect(messagingUi.extensions?.['login.sent']).toEqual([PasswordInstead])
  })
})
