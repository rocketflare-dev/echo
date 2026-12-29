/**
 * A community channel's page: who sees what on it, and how a guest comes back to it. Here and not under
 * `tests/messaging`, because the page is the app shell's and a domain's tests may not import it.
 */
import {
  IDS,
  makeSession,
  makeTenant,
  type RouteTable,
  renderWithProviders,
  requestBody,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { ProtectedRoute } from '@rocketflare/kit-ui/components/guards/ProtectedRoute'
import { useAuth } from '@rocketflare/kit-ui/hooks/useAuth'
import {
  communityPage,
  rememberCommunityPage,
  rememberLinkAsked,
} from '@rocketflare/kit-ui/navigation/navigation'
import type { JoiningPage, JoiningStanding } from '@rocketflare/shared/joining-page/index'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import CommunityPage from '@/ui/pages/CommunityPage'
import Login from '@/ui/pages/Login'

const PATH = '/community/rocketflare'
const PUBLIC = 'GET /api/hooks/messaging/community/rocketflare'
const STANDING = 'GET /api/messaging/community/rocketflare'
const JOIN = 'POST /api/messaging/community/rocketflare/join'
const REQUEST = 'POST /auth/magic-link/request'
const CHANNEL = '00000000-0000-4000-8000-000000000777'

const PAGE: JoiningPage = {
  slug: 'rocketflare',
  name: 'rocketflare',
  about: 'Questions about building on the kit.',
  workspaceName: 'Acme',
  people: 42,
  state: 'open',
  pictureUrl: '/api/hooks/messaging/community/rocketflare/picture?v=1',
}
const standing = (patch: Partial<JoiningStanding> = {}): JoiningStanding => ({
  channelId: CHANNEL,
  standing: 'may_join',
  askName: false,
  ...patch,
})
const guest = () => makeSession({ tenant: makeTenant({ role: 'guest' }) })

function At() {
  const { pathname, search } = useLocation()
  const { logout } = useAuth()
  return (
    <>
      <span data-testid="at">{pathname + search}</span>
      <button type="button" onClick={() => void logout()}>
        Sign out here
      </button>
    </>
  )
}

function open(
  routes: RouteTable = {},
  {
    session = null,
    route = PATH,
  }: { session?: ReturnType<typeof makeSession> | null; route?: string } = {}
) {
  const fetch = stubFetch({
    [PUBLIC]: PAGE,
    '/auth/methods': { magicLink: true, providers: ['google'], devLogin: true },
    [REQUEST]: () => new Response(null, { status: 202 }),
    'POST /auth/logout': () => new Response(null, { status: 204 }),
    ...routes,
  })
  renderWithProviders(
    <Routes>
      <Route path="/community/:slug" element={<CommunityPage />} />
      <Route path="/login" element={<Login />} />
      <Route
        path="/channels"
        element={
          <ProtectedRoute>
            <At />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<At />} />
    </Routes>,
    { route, session }
  )
  return fetch
}

const heading = () => screen.findByRole('heading', { level: 1, name: '#rocketflare' })
const send = () => screen.findByRole('button', { name: 'Email me a sign-in link' })

async function ask(email = 'sam@example.com') {
  await userEvent.type(await screen.findByRole('textbox', { name: 'Email address' }), email)
  await waitFor(async () => expect(await send()).toBeEnabled())
  await userEvent.click(await send())
  await screen.findByRole('heading', { name: 'Check your email' })
}

describe("a community channel's page", () => {
  it('R1 offers the emailed link alone, returning here', async () => {
    const fetch = open()
    await heading()
    await send()
    expect(screen.queryByRole('button', { name: /Continue with/ })).toBeNull()
    expect(screen.queryByText(/work account|Dev quick login/)).toBeNull()
    await ask()
    expect(requestBody(fetch, REQUEST)).toEqual({ email: 'sam@example.com', redirectTo: PATH })
  })

  it('R6 shows the channel in the sign-in frame, with its picture, and names the page', async () => {
    open()
    await heading()
    expect(screen.getByTestId('login-panel')).toBeInTheDocument()
    expect(document.querySelector('img[src$="picture?v=1"]')).not.toBeNull()
    expect(screen.getByText('in Acme · 42 people')).toBeInTheDocument()
    expect(screen.getByText(PAGE.about)).toBeInTheDocument()
    expect(screen.getByText(/New or coming back/)).toBeInTheDocument()
    expect(screen.getByText(/you can read it and write in it/)).toBeInTheDocument()
    expect(document.title).toMatch(/^#rocketflare · /)
  })

  it('R6 draws a # where the channel has no picture', async () => {
    open({ [PUBLIC]: { ...PAGE, pictureUrl: null, people: 1 } })
    await heading()
    expect(screen.getByTestId('channel-mark')).toBeInTheDocument()
    expect(screen.getByText('in Acme · 1 person')).toBeInTheDocument()
  })

  it('R6 asks someone new what to call them, empty, then joins and opens the channel', async () => {
    const fetch = open(
      { [STANDING]: standing({ askName: true }), [JOIN]: { channelId: CHANNEL } },
      { session: guest() }
    )
    const name = await screen.findByRole('textbox', { name: 'What should people call you?' })
    expect(name).toHaveValue('')
    await userEvent.click(screen.getByRole('button', { name: 'Join #rocketflare' }))
    expect(await screen.findByText('Enter a name')).toBeInTheDocument()
    expect(requestBody(fetch, JOIN)).toBeUndefined()
    await userEvent.type(name, 'Sam')
    await userEvent.click(screen.getByRole('button', { name: 'Join #rocketflare' }))
    expect(await screen.findByTestId('at')).toHaveTextContent(`/channels/${CHANNEL}`)
    expect(requestBody(fetch, JOIN)).toEqual({ name: 'Sam' })
    expect(communityPage()).toBe(PATH)
  })

  it('R6 a colleague who has not joined presses Join, and is asked no name', async () => {
    const fetch = open(
      { [STANDING]: standing(), [JOIN]: { channelId: CHANNEL } },
      { session: makeSession() }
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Join #rocketflare' }))
    await screen.findByTestId('at')
    expect(requestBody(fetch, JOIN)).toEqual({})
    expect(communityPage()).toBeNull()
  })

  it('R8 someone already in goes straight to the channel', async () => {
    open({ [STANDING]: standing({ standing: 'in' }) }, { session: guest() })
    expect(await screen.findByTestId('at')).toHaveTextContent(`/channels/${CHANNEL}`)
    expect(communityPage()).toBe(PATH)
  })

  it('R8 a guest who signs out comes back to the page, not the staff sign-in', async () => {
    open({ [STANDING]: standing({ standing: 'in' }) }, { session: guest() })
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out here' }))
    await heading()
    expect(screen.queryByRole('heading', { name: 'Sign in' })).toBeNull()
  })

  it('R8 a guest whose session has ended is brought back to the page', async () => {
    rememberCommunityPage(PATH)
    open({}, { route: '/channels' })
    await heading()
  })

  it('R8 someone who is no longer a guest is not sent back to it', async () => {
    rememberCommunityPage(PATH)
    open({}, { session: makeSession(), route: '/elsewhere' })
    await waitFor(() => expect(communityPage()).toBeNull())
  })

  it.each([
    ['closed', "#rocketflare isn't taking new people."],
    ['full', '#rocketflare is full.'],
  ] as const)('R8 %s to new people, it still signs people in', async (state, words) => {
    open({ [PUBLIC]: { ...PAGE, state } })
    expect(await screen.findByText(new RegExp(words))).toHaveTextContent(
      "If you're already in it, sign in here."
    )
    await ask()
    expect(screen.getByText(/a sign-in link is on its way/)).toBeInTheDocument()
  })

  it.each([
    ['removed', /You were removed from #rocketflare/],
    ['closed', /isn't taking new people/],
    ['full', /is full/],
  ] as const)('R8 signed in and %s, it says why and offers no way in', async (why, words) => {
    open({ [STANDING]: standing({ standing: why }) }, { session: guest() })
    expect(await screen.findByText(words)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Join/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('R8 removed between looking and joining, it says so', async () => {
    let removed = false
    open(
      {
        [STANDING]: () => Response.json(standing({ standing: removed ? 'removed' : 'may_join' })),
        [JOIN]: () => {
          removed = true
          return Response.json(
            { error: 'Removed', statusCode: 403, code: 'community_removed' },
            { status: 403 }
          )
        },
      },
      { session: guest() }
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Join #rocketflare' }))
    expect(await screen.findByText(/You were removed/)).toBeInTheDocument()
  })

  it('R8 signed in to another workspace of theirs, it offers to switch', async () => {
    const here = makeTenant({ id: IDS.tenant, name: 'Other', slug: 'other' })
    const theirs = makeTenant({ id: CHANNEL, name: 'Acme', slug: 'acme' })
    open({}, { session: makeSession({ tenant: here, tenants: [here, theirs] }) })
    expect(await screen.findByRole('button', { name: 'Switch to Acme' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Email address' })).toBeNull()
  })

  it('R8 signed in somewhere with no part in it, it offers the email form', async () => {
    const here = makeTenant({ name: 'Other', slug: 'other' })
    open({}, { session: makeSession({ tenant: here }) })
    expect(await screen.findByRole('textbox', { name: 'Email address' })).toBeInTheDocument()
  })

  it('R8 an address with no channel says so', async () => {
    open({}, { route: '/community/nothing-here' })
    expect(await screen.findByRole('heading', { name: "There's no channel here" })).toBeVisible()
  })

  it('R8 a page that does not load can be tried again', async () => {
    let down = true
    open({
      [PUBLIC]: () =>
        down
          ? Response.json({ error: 'no', statusCode: 500 }, { status: 500 })
          : Response.json(PAGE),
    })
    const again = await screen.findByRole('button', { name: 'Try again' })
    down = false
    await userEvent.click(again)
    await heading()
  })

  it.each([
    ['expired', /has expired or has already been used/],
    ['invalid_token', /isn't valid/],
  ])('R8 a link asked for here that fails (%s) comes back here', async (code, words) => {
    rememberLinkAsked(PATH)
    open({}, { route: `/login?error=${code}` })
    await heading()
    expect(await screen.findByRole('alert')).toHaveTextContent(words)
  })

  it('R8 a failed link asked for nowhere else stays on the sign-in page', async () => {
    open({}, { route: '/login?error=expired' })
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('R8 asking for a link remembers where a failed one belongs', async () => {
    open()
    await ask()
    expect(localStorage.getItem('echo.link-asked')).toContain(PATH)
    expect(localStorage.getItem('echo.link-asked')).not.toContain('sam@')
  })
})
