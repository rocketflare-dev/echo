/** Ask Echo, the kit's chat page at `/chat`: its row in the panel, its welcome and its refusals. */
import {
  errorResponse,
  jsonResponse,
  makeSession,
  makeTenant,
  paged,
  requestBody,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '@/ui/App'

const ID = '00000000-0000-4000-8000-000000000001'
const CHANNEL = '00000000-0000-4000-8000-000000000002'
const AT = '2026-12-01T10:00:00.000Z'
const conversation = {
  id: ID,
  tenantId: CHANNEL,
  userId: CHANNEL,
  title: 'The release date',
  provider: 'workers_ai',
  model: 'm',
  createdAt: AT,
  updatedAt: AT,
  lastMessageAt: AT,
}
const answer = {
  id: CHANNEL,
  conversationId: ID,
  role: 'assistant',
  content: `It is Friday, [said in #general](/channels/${CHANNEL}?message=${ID}).`,
  createdAt: AT,
}

interface Server {
  role?: 'owner' | 'member'
  domains?: string[]
  ready?: boolean
  messages?: unknown[]
  send?: () => Response
}

function open(path: string, server: Server = {}) {
  const tenant = makeTenant({ role: server.role ?? 'member' })
  const session = makeSession({
    tenant,
    tenants: [tenant],
    ...(server.domains ? { domains: server.domains } : {}),
  })
  const fetched = stubFetch({
    '/auth/session': () => session,
    '/api/ai/config/readiness/chat': { ready: server.ready ?? true },
    '/api/chat/conversations': () => paged([conversation]),
    'POST /api/chat/conversations': () => jsonResponse(conversation, 201),
    [`/api/chat/conversations/${ID}`]: () => ({
      ...conversation,
      messages: server.messages ?? [],
    }),
    [`POST /api/chat/conversations/${ID}/messages`]: () =>
      server.send?.() ?? errorResponse(500, 'Unexpected', 'internal'),
  })
  vi.stubGlobal(
    'WebSocket',
    class {
      send() {}
      close() {}
    }
  )
  window.history.pushState({}, '', path)
  render(<App />)
  return { fetched, user: userEvent.setup() }
}

const wait = { timeout: 5000 }
const heading = (name: string) => screen.findByRole('heading', { name }, wait)
const nav = () => within(screen.getByRole('navigation', { name: 'Main' }))
const overBudget = () =>
  jsonResponse(
    {
      error: "This organisation's chat spend today has reached its cap",
      statusCode: 429,
      code: 'ai_budget_exceeded',
      details: { scope: 'chat', key: 'core', limit: 10, spent: 10 },
    },
    429
  )

afterEach(() => vi.unstubAllGlobals())

describe('the way in', () => {
  it('has an "Ask Echo" row after Threads, and a welcome with examples', async () => {
    open('/chat')
    expect(await heading('Ask Echo')).toBeVisible()
    const names = nav()
      .getAllByRole('link')
      .map(link => link.textContent)
    expect(names.indexOf('Ask Echo')).toBe(names.indexOf('Threads') + 1)
    expect(nav().getByRole('link', { name: 'Ask Echo' })).toHaveAttribute('href', '/chat')
    expect(
      within(screen.getByRole('list', { name: 'Example questions' })).getAllByRole('button')
    ).toHaveLength(3)
    expect(document.body.textContent).not.toMatch(/\bchat\b/i)
  })

  it('R9 turned off for the workspace: no row, and the page is not found', async () => {
    open('/chat', { role: 'owner', domains: ['messaging'] })
    expect(await heading('Page not found')).toBeVisible()
    expect(nav().queryByRole('link', { name: 'Ask Echo' })).toBeNull()
  })
})

describe('answers', () => {
  it('R1 a link in an answer opens the message in the app', async () => {
    const { user } = open(`/chat/${ID}`, { messages: [answer] })
    const link = await screen.findByRole('link', { name: 'said in #general' }, wait)
    expect(link).toHaveAttribute('href', `/channels/${CHANNEL}?message=${ID}`)
    expect(link).not.toHaveAttribute('target')
    await user.click(link)
    expect(window.location.pathname + window.location.search).toBe(
      `/channels/${CHANNEL}?message=${ID}`
    )
  })

  it('R1 a picked example starts a thread and is asked there', async () => {
    const { user, fetched } = open('/chat')
    const example = 'What did we decide about the release date?'
    await user.click(await screen.findByRole('button', { name: example }, wait))
    await waitFor(
      () =>
        expect(requestBody(fetched, `POST /api/chat/conversations/${ID}/messages`)).toEqual({
          content: example,
        }),
      wait
    )
    expect(window.location.pathname).toBe(`/chat/${ID}`)
  })
})

describe('when it cannot answer', () => {
  it("R10 the day's limit stays on the page and the question stays in the box", async () => {
    const { user } = open(`/chat/${ID}`, { send: overBudget })
    const box = await screen.findByRole('textbox', { name: 'Your question' }, wait)
    await waitFor(() => expect(box).toBeEnabled())
    await user.type(box, 'When do we ship?{Enter}')
    const notice = await screen.findByRole('status', { name: 'Daily limit' })
    expect(notice).toHaveTextContent("Ask Echo has reached today's limit")
    expect(notice).toHaveTextContent('until it starts again at midnight UTC')
    expect(box).toHaveValue('When do we ship?')
    // No toast beside it, and nothing that says "chat".
    expect(screen.queryByText(/spend today has reached/)).toBeNull()
    expect(document.body.textContent).not.toMatch(/\bchat\b/i)
    // It is still there after going back to the welcome.
    await user.click(screen.getByRole('link', { name: 'Back to Ask Echo' }))
    expect(screen.getByRole('status', { name: 'Daily limit' })).toBeVisible()
  })

  it('R12 with no model set up, an owner is sent to Settings, AI', async () => {
    open('/chat', { role: 'owner', ready: false })
    expect(await screen.findByText("Ask Echo isn't set up yet", {}, wait)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Set up AI' })).toHaveAttribute(
      'href',
      '/settings?tab=ai'
    )
    expect(screen.queryByRole('list', { name: 'Example questions' })).toBeNull()
  })

  it('R12 with no model set up, a member is told who can add one', async () => {
    open(`/chat/${ID}`, { ready: false })
    expect(await screen.findByText(/Ask an owner or admin to add one/, {}, wait)).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Set up AI' })).toBeNull()
  })
})
