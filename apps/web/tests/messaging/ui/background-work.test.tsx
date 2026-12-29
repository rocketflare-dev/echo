/** Background work, as an owner or admin sees it on the Agents page. */
import { renderWithProviders, stubFetch } from '@rocketflare/kit-testkit/integration'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import BackgroundWork from '@/messaging/ui/background/BackgroundWork'
import { CHANNEL, uuid } from './harness'

afterEach(() => vi.unstubAllGlobals())

const ran = (id: string, patch: object) => ({
  id,
  type: 'knowledge.extract',
  failed: false,
  startedAt: new Date().toISOString(),
  durationMs: 1200,
  about: '#general',
  facts: null,
  decisions: null,
  later: false,
  ...patch,
})

it('says what ran, what waits and what is private', async () => {
  const fetch = stubFetch({
    'POST /api/messaging/background-work/read-now': () => ({ queued: true }),
    '/api/messaging/background-work/a/steps': () => ({
      steps: [
        {
          id: 's',
          depth: 0,
          kind: 'llm',
          name: 'chat',
          model: 'clef',
          failed: false,
          durationMs: 900,
          inputTokens: 1200,
          outputTokens: 0,
        },
      ],
      more: false,
    }),
    '/api/messaging/background-work': () => ({
      items: [
        ran('a', { facts: 2 }),
        ran('b', { type: 'messaging.index-thread', about: null }),
        ran('c', { type: 'messaging.read-chat', failed: true }),
        ran('d', { type: 'messaging.earlier-answer', decisions: 1 }),
        ran('e', { type: 'messaging.notice', later: true }),
      ],
      pagination: { page: 1, pageSize: 20, total: 5, totalPages: 1 },
      waiting: [
        {
          id: uuid(5),
          channelId: CHANNEL,
          channelName: 'general',
          thread: true,
          unread: 1,
          readAt: new Date(Date.now() + 600_000).toISOString(),
        },
      ],
    }),
  })
  renderWithProviders(<BackgroundWork />)
  const rows = within(await screen.findByRole('table', { name: 'What ran' })).getAllByRole('row')
  expect(rows[1]).toHaveTextContent(/Looked for facts.*#general.*2 facts/)
  expect(rows[2]).toHaveTextContent(/Made a conversation searchable.*Private.*Done/)
  expect(rows[3]).toHaveTextContent(/Read a chat.*Failed/)
  expect(rows[4]).toHaveTextContent(/Noticed a decision.*1 decision suggested/)
  expect(rows[5]).toHaveTextContent(/Not read yet/)
  const waiting = screen.getByRole('table', { name: 'Waiting to be read' })
  expect(waiting).toHaveTextContent(/Thread in #general/)
  expect(within(waiting).getByRole('link')).toHaveAttribute(
    'href',
    `/channels/${CHANNEL}?thread=${uuid(5)}`
  )
  await userEvent.click(within(waiting).getByRole('button', { name: /now/ }))
  const asked = fetch.mock.calls.find(([, init]) => init?.method === 'POST')
  expect(JSON.parse(String(asked?.[1]?.body))).toEqual({ channelId: CHANNEL, rootId: uuid(5) })
  expect(within(waiting).getByRole('button', { name: 'Reading…' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Looked for facts' }))
  expect(await screen.findByRole('list', { name: 'Steps' })).toHaveTextContent(
    /Asked a model.*clef.*tokens/
  )
})
