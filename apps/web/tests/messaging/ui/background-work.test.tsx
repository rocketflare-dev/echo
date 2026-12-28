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
  ...patch,
})

it('says what ran, what waits and what is private', async () => {
  const fetch = stubFetch({
    'POST /api/messaging/background-work/read-now': () => ({ queued: true }),
    '/api/messaging/background-work': () => ({
      items: [
        ran('a', { facts: 2 }),
        ran('b', { type: 'messaging.index-thread', about: null }),
        ran('c', { type: 'messaging.read-chat', failed: true }),
      ],
      pagination: { page: 1, pageSize: 20, total: 3, totalPages: 1 },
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
  const rows = within(await screen.findByRole('table', { name: 'Background work' })).getAllByRole(
    'row'
  )
  expect(rows[1]).toHaveTextContent(/Looked for facts.*#general.*2 facts/)
  expect(rows[2]).toHaveTextContent(/Made a conversation searchable.*Private.*Done/)
  expect(rows[3]).toHaveTextContent(/Read a chat.*Failed/)
  const waiting = screen.getByRole('list', { name: 'Waiting to be read' })
  expect(waiting).toHaveTextContent(/1 message to read at .*if nobody speaks before then/)
  expect(within(waiting).getByRole('link')).toHaveAttribute(
    'href',
    `/channels/${CHANNEL}?thread=${uuid(5)}`
  )
  await userEvent.click(within(waiting).getByRole('button', { name: /now/ }))
  const asked = fetch.mock.calls.find(([, init]) => init?.method === 'POST')
  expect(JSON.parse(String(asked?.[1]?.body))).toEqual({ channelId: CHANNEL, rootId: uuid(5) })
})
