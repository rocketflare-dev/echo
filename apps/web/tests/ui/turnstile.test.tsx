/** Turnstile on the sign-in page: the widget, waiting for its answer, and what a refusal says. */
import { renderWithProviders, requestBody, stubFetch } from '@rocketflare/kit-testkit/integration'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Login from '@/ui/pages/Login'

const REQUEST = 'POST /auth/magic-link/request'
const SITE_KEY = 'fake-site-key'

interface Options {
  sitekey: string
  action: string
  theme: string
  callback: (token: string) => void
  'expired-callback': () => void
  'error-callback': () => boolean
}

function fakeTurnstile() {
  const widgets: Options[] = []
  const api = {
    widgets,
    render: vi.fn((_element: HTMLElement, options: Options) => `widget-${widgets.push(options)}`),
    reset: vi.fn(),
    remove: vi.fn(),
  }
  window.turnstile = api as unknown as Window['turnstile']
  return api
}

const scripts = () =>
  document.querySelectorAll<HTMLScriptElement>(
    'script[src^="https://challenges.cloudflare.com/turnstile/"]'
  )

function open(methods: Record<string, unknown> = {}, request?: () => Response) {
  const fetch = stubFetch({
    '/auth/methods': {
      magicLink: true,
      providers: ['google'],
      devLogin: false,
      turnstileSiteKey: SITE_KEY,
      ...methods,
    },
    [REQUEST]: request ?? (() => new Response(null, { status: 202 })),
  })
  renderWithProviders(<Login />, { route: '/login', session: null })
  return fetch
}

const send = () =>
  screen.findByRole('button', { name: /Email me a sign-in link|Checking you're a person/ })
const address = () => screen.getByRole('textbox', { name: 'Email address' })

afterEach(() => {
  delete window.turnstile
  for (const script of scripts()) script.remove()
  document.documentElement.removeAttribute('data-theme')
})

describe('Turnstile on the sign-in page', () => {
  it('R7 without a site key nothing is loaded and the button works at once', async () => {
    const fetch = open({ turnstileSiteKey: undefined })
    expect(await send()).toBeEnabled()
    expect(screen.queryByTestId('turnstile')).toBeNull()
    expect(scripts()).toHaveLength(0)
    await userEvent.type(address(), 'sam@example.com')
    await userEvent.click(await send())
    await screen.findByText('Check your email')
    expect(requestBody(fetch, REQUEST)).toEqual({ email: 'sam@example.com' })
  })

  it('R7 the button waits for the widget, says so, and sends its answer', async () => {
    const turnstile = fakeTurnstile()
    const fetch = open()
    expect(await send()).toBeDisabled()
    expect(await send()).toHaveTextContent("Checking you're a person…")
    expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeEnabled()
    await waitFor(() => expect(turnstile.widgets).toHaveLength(1))
    expect(turnstile.widgets[0]).toMatchObject({ sitekey: SITE_KEY, action: 'sign-in-link' })
    act(() => turnstile.widgets[0].callback('token-one'))
    expect(await send()).toBeEnabled()
    expect(await send()).toHaveTextContent('Email me a sign-in link')
    await userEvent.type(address(), 'sam@example.com')
    await userEvent.click(await send())
    await screen.findByText('Check your email')
    expect(requestBody(fetch, REQUEST)).toEqual({
      email: 'sam@example.com',
      turnstileToken: 'token-one',
    })
  })

  it('R7 an expired answer is thrown away and another is asked for', async () => {
    const turnstile = fakeTurnstile()
    open()
    await waitFor(() => expect(turnstile.widgets).toHaveLength(1))
    act(() => turnstile.widgets[0].callback('token-one'))
    act(() => turnstile.widgets[0]['expired-callback']())
    expect(await send()).toBeDisabled()
    expect(turnstile.reset).toHaveBeenCalledWith('widget-1')
  })

  it.each([
    ['turnstile_failed', 400, /couldn't confirm you're a person, so nothing was sent/],
    ['turnstile_unavailable', 503, /isn't answering, so nothing was sent/],
  ])('R7 %s says what happened, keeps the address and asks again', async (code, status, words) => {
    const turnstile = fakeTurnstile()
    open({}, () => Response.json({ error: 'no', statusCode: status, code }, { status }))
    await waitFor(() => expect(turnstile.widgets).toHaveLength(1))
    act(() => turnstile.widgets[0].callback('token-one'))
    await userEvent.type(address(), 'sam@example.com')
    await userEvent.click(await send())
    expect(await screen.findByText(words)).toBeInTheDocument()
    expect(address()).toHaveValue('sam@example.com')
    expect(turnstile.reset).toHaveBeenCalledWith('widget-1')
    expect(await send()).toBeDisabled()
  })

  it('R7 the widget follows the theme and each change of it', async () => {
    const turnstile = fakeTurnstile()
    open()
    await waitFor(() => expect(turnstile.widgets.length).toBeGreaterThan(0))
    for (const [name, theme] of [
      ['rocketflare-dark', 'dark'],
      ['rocketflare-light', 'light'],
    ]) {
      act(() => document.documentElement.setAttribute('data-theme', name))
      await waitFor(() => expect(turnstile.widgets.at(-1)?.theme).toBe(theme))
    }
    expect(turnstile.remove).toHaveBeenCalled()
  })

  it('R7 a script that does not load is said, and Try again loads it once more', async () => {
    open()
    await waitFor(() => expect(scripts()).toHaveLength(1))
    expect(scripts()[0].src).toContain('api.js?render=explicit')
    act(() => void fireEvent.error(scripts()[0]))
    expect(await screen.findByText(/didn't load/)).toBeInTheDocument()
    expect(await send()).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(scripts()).toHaveLength(1))
    const turnstile = fakeTurnstile()
    act(() => void fireEvent.load(scripts()[0]))
    await waitFor(() => expect(turnstile.widgets).toHaveLength(1))
  })

  it('R7 a widget that errors is said, with Try again', async () => {
    const turnstile = fakeTurnstile()
    open()
    await waitFor(() => expect(turnstile.widgets).toHaveLength(1))
    act(() => void turnstile.widgets[0]['error-callback']())
    expect(await screen.findByText(/didn't load/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(turnstile.widgets).toHaveLength(2))
  })
})
