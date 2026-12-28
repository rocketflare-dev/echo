/** The policy links and the agreement screen, against a fake of the server's two routes. */
import {
  errorResponse,
  jsonResponse,
  makeSession,
  makeTenant,
  type RouteTable,
  renderWithProviders,
  requestBody,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { Agreement, Policies } from '@rocketflare/shared/policies/index'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { messagingUi } from '@/messaging/ui'
import { AgreementGate } from '@/messaging/ui/policies/AgreementGate'
import { AgreementSetting } from '@/messaging/ui/policies/AgreementSetting'
import { PoliciesSection, SignInPolicyLinks } from '@/messaging/ui/policies/PolicyLinks'

const URL = '/api/messaging/agreement'
const POLICIES: Policies = {
  privacyUrl: 'https://policies.example.test/privacy',
  termsUrl: 'https://policies.example.test/terms',
  deleteAccountUrl: 'https://policies.example.test/delete',
}
const BLANK: Policies = { privacyUrl: null, termsUrl: null, deleteAccountUrl: null }
const asked = (patch: Partial<Agreement> = {}): Agreement => ({
  policies: POLICIES,
  needed: true,
  agreedBefore: false,
  termsVersion: '2026-01-01',
  aiCompany: 'Cloudflare',
  ...patch,
})

function gate(
  routes: RouteTable,
  { route = '/channels', role = 'member' as 'member' | 'support' } = {}
) {
  const fetchMock = stubFetch(routes)
  const view = renderWithProviders(<AgreementGate />, {
    route,
    session: { ...makeSession(), tenant: makeTenant({ role }) },
  })
  return { ...view, fetchMock, user: userEvent.setup() }
}
const dialog = (name = 'Before you start') => screen.findByRole('dialog', { name })
const calls = (fetchMock: ReturnType<typeof stubFetch>, method: string) =>
  fetchMock.mock.calls.filter(
    ([input, init]) => String(input).includes(URL) && (init?.method ?? 'GET') === method
  )

afterEach(() => localStorage.clear())

describe('policy links', () => {
  it.each([
    ['blank', () => jsonResponse(BLANK)],
    ['failed', () => errorResponse(404, 'No')],
  ])('R2 shows no link of ours when the settings are %s', async (_, answer) => {
    const fetchMock = stubFetch({ 'GET /api/policies': answer })
    renderWithProviders(
      <>
        <SignInPolicyLinks />
        <PoliciesSection />
      </>
    )
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.queryByText('Policies')).not.toBeInTheDocument()
  })

  it('R1 the account page has a Policies group, without the delete page', async () => {
    stubFetch({ 'GET /api/policies': POLICIES })
    renderWithProviders(<PoliciesSection />)
    expect(await screen.findByRole('link', { name: 'Terms' })).toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(2)
    expect(messagingUi.extensions?.['account.sections']).toContainEqual(
      expect.objectContaining({ panels: expect.arrayContaining([PoliciesSection]) })
    )
    expect(messagingUi.extensions?.['app.root']).toContain(AgreementGate)
    expect(messagingUi.extensions?.['login.footer']).toContain(SignInPolicyLinks)
  })
})

describe('the agreement screen', () => {
  it('R1 asks for two separate ticks before Continue, and records what was shown', async () => {
    const { user, fetchMock } = gate({
      [`GET ${URL}`]: asked(),
      [`PUT ${URL}`]: asked({ needed: false }),
    })
    const box = await dialog()
    const [terms, ai] = within(box).getAllByRole('checkbox')
    const onward = within(box).getByRole('button', { name: 'Continue' })
    expect(terms).toHaveAccessibleName('I agree to the Terms of Service')
    expect(ai).toHaveAccessibleName(/messages and documents are sent to Cloudflare/)
    expect(within(box).getByRole('link', { name: 'privacy policy' })).toHaveAttribute(
      'target',
      '_blank'
    )
    await waitFor(() => expect(terms).toHaveFocus())
    expect(terms).not.toBeChecked()
    expect(ai).not.toBeChecked()
    expect(onward).toBeDisabled()
    await user.click(terms as HTMLElement)
    expect(onward).toBeDisabled()
    await user.click(ai as HTMLElement)
    await user.click(onward)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(requestBody(fetchMock, `PUT ${URL}`)).toEqual({
      termsVersion: '2026-01-01',
      aiCompany: 'Cloudflare',
      terms: true,
      ai: true,
    })
  })

  it('R1 asks again, unticked, when what is asked changed meanwhile', async () => {
    let now = asked()
    const { user } = gate({
      [`GET ${URL}`]: () => jsonResponse(now),
      [`PUT ${URL}`]: () => {
        now = asked({ aiCompany: 'Anthropic' })
        return errorResponse(409, 'Changed', 'agreement_changed')
      },
    })
    const box = await dialog()
    for (const tick of within(box).getAllByRole('checkbox')) await user.click(tick)
    await user.click(within(box).getByRole('button', { name: 'Continue' }))
    expect(await within(box).findByText(/sent to Anthropic/)).toBeInTheDocument()
    expect(within(box).getByRole('alert')).toHaveTextContent('has changed')
    for (const tick of within(box).getAllByRole('checkbox')) expect(tick).not.toBeChecked()
  })

  it('R1 says the terms have changed to someone who agreed before', async () => {
    gate({ [`GET ${URL}`]: asked({ agreedBefore: true }) })
    expect(await dialog('Our terms have changed')).toBeInTheDocument()
  })

  it('R1 offers Sign out', async () => {
    const { user, fetchMock } = gate({
      [`GET ${URL}`]: asked(),
      'POST /auth/logout': () => new Response(null, { status: 204 }),
    })
    await user.click(within(await dialog()).getByRole('button', { name: 'Sign out' }))
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/auth/logout'))).toBe(
        true
      )
    )
  })

  it('R1 never covers the app when the request fails', async () => {
    const { fetchMock } = gate({ [`GET ${URL}`]: () => errorResponse(403, 'No') })
    await waitFor(() => expect(calls(fetchMock, 'GET')).toHaveLength(1))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each([
    ['a platform admin visiting', { role: 'support' as const }],
    ['the native sign-in page', { route: '/native/confirm' }],
    ['a holding page', { route: '/select-tenant' }],
  ])('R1 asks nothing of %s', async (_, where) => {
    const { fetchMock } = gate({ [`GET ${URL}`]: asked() }, where)
    await new Promise(done => setTimeout(done, 20))
    expect(calls(fetchMock, 'GET')).toHaveLength(0)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('Settings, General', () => {
  const PATH = `${URL}/setting`
  const show = (role: 'member' | 'admin' | 'owner', routes: RouteTable) => {
    const fetchMock = stubFetch(routes)
    renderWithProviders(<AgreementSetting />, {
      session: { ...makeSession(), tenant: makeTenant({ role }) },
    })
    return fetchMock
  }

  const NONE = {
    asks: false,
    privacyUrl: null,
    termsUrl: null,
    defaults: { privacyUrl: null, termsUrl: null },
  }
  const TERMS = 'https://acme.example.test/terms'

  it('cannot ask until there is a terms link, and refuses what is no address', async () => {
    const fetchMock = show('admin', {
      [`GET ${PATH}`]: NONE,
      [`PUT ${PATH}`]: { ...NONE, asks: true, termsUrl: TERMS },
    })
    const user = userEvent.setup()
    expect(await screen.findByRole('checkbox', { name: /Ask people to agree/ })).toBeDisabled()
    const terms = screen.getByRole('textbox', { name: 'Terms of service' })
    await user.type(terms, 'acme')
    await user.click(screen.getByRole('button', { name: 'Save links' }))
    expect(await screen.findByText(/Enter a web address/)).toBeInTheDocument()
    await user.clear(terms)
    await user.type(terms, TERMS)
    await user.click(screen.getByRole('button', { name: 'Save links' }))
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: /Ask people to agree/ })).toBeChecked()
    )
    expect(requestBody(fetchMock, `PUT ${PATH}`)).toEqual({ privacyUrl: null, termsUrl: TERMS })
    expect(messagingUi.extensions?.['settings.general']).toContain(AgreementSetting)
  })

  it('an owner turns the asking off', async () => {
    const fetchMock = show('owner', {
      [`GET ${PATH}`]: { ...NONE, asks: true, termsUrl: TERMS },
      [`PUT ${PATH}`]: { ...NONE, termsUrl: TERMS },
    })
    const box = await screen.findByRole('checkbox', { name: /Ask people to agree/ })
    await userEvent.setup().click(box)
    await waitFor(() => expect(box).not.toBeChecked())
    expect(requestBody(fetchMock, `PUT ${PATH}`)).toEqual({ asks: false })
  })

  it('shows the server’s links as what an empty field means, and can ask with them', async () => {
    const defaults = { privacyUrl: POLICIES.privacyUrl, termsUrl: POLICIES.termsUrl }
    show('owner', { [`GET ${PATH}`]: { ...NONE, asks: true, defaults } })
    expect(await screen.findByRole('checkbox', { name: /Ask people to agree/ })).toBeEnabled()
    expect(screen.getByRole('textbox', { name: 'Terms of service' })).toHaveAttribute(
      'placeholder',
      POLICIES.termsUrl
    )
  })

  it('is not there for a member', () => {
    expect(show('member', {})).not.toHaveBeenCalled()
    expect(screen.queryByText('Policies')).not.toBeInTheDocument()
  })
})
