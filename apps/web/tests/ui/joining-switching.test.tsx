/** A person in two workspaces switches in the app's own shell. */
import {
  IDS,
  makeSession,
  makeTenant,
  notFoundResponse,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { Channel } from '@rocketflare/shared/channels/index'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from '@/ui/App'

vi.mock('@/messaging/ui/messages/ConversationPane', () => ({
  ConversationPane: ({ channel }: { channel: { name: string | null } }) => (
    <div data-testid="pane">{channel.name}</div>
  ),
}))

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

function channel(n: number, name: string): Channel {
  return {
    id: id(n),
    kind: 'public',
    name,
    createdByUserId: IDS.user,
    createdAt: new Date('2026-03-03T12:00:00Z'),
    isMember: true,
    canRemoveMembers: false,
    lastSeq: 0,
    lastReadSeq: 0,
    unread: false,
    unreadMentions: 0,
    canMentionChannel: true,
    notify: 'mentions',
    withEcho: false,
    people: [],
  }
}

afterEach(() => vi.unstubAllGlobals())

it('R8: switching workspace leaves no channel of the first on screen', async () => {
  const acme = makeTenant()
  const beta = makeTenant({ id: IDS.otherTenant, name: 'Beta', slug: 'beta', role: 'member' })
  const tenants = [acme, beta]
  const first = channel(1, 'acme-plans')
  const second = channel(2, 'beta-news')
  let session = makeSession({ tenant: acme, tenants })
  const mine = () => (session.tenant?.id === acme.id ? first : second)
  stubFetch({
    '/auth/session': () => session,
    'POST /auth/select-tenant': () => {
      session = makeSession({ tenant: beta, tenants })
      return session
    },
    '/api/messaging/channels': () => ({ items: [mine()] }),
    // As the server answers: the first workspace's channel does not exist from the second.
    [`/api/messaging/channels/${first.id}`]: () =>
      session.tenant?.id === acme.id ? first : notFoundResponse(),
    [`/api/messaging/channels/${second.id}`]: second,
  })
  vi.stubGlobal(
    'WebSocket',
    class {
      send() {}
      close() {}
    }
  )
  window.history.pushState({}, '', `/channels/${first.id}`)
  render(<App />)
  const user = userEvent.setup()
  expect(await screen.findByTestId('pane', {}, { timeout: 5000 })).toHaveTextContent('acme-plans')

  await user.click(screen.getByLabelText(/: Acme$/))
  await user.click(screen.getByRole('button', { name: /Beta/ }))
  await screen.findByLabelText(/: Beta$/)
  await waitFor(() => expect(window.location.pathname).toBe(`/channels/${second.id}`))
  await waitFor(() => expect(screen.queryAllByText('acme-plans')).toHaveLength(0))

  // `/` sends them on to the new workspace's own conversation.
  expect(await screen.findByText('beta-news', { selector: '[data-testid="pane"]' })).toBeVisible()
  expect(screen.queryAllByText('acme-plans')).toHaveLength(0)
})
