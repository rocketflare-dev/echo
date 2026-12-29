/** Settings → Ask Echo for owners, and what a member is told in Ask Echo. */
import { renderWithProviders, stubFetch } from '@rocketflare/kit-testkit/integration'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { messagingUi } from '@/messaging/ui'
import EchoSettings from '@/messaging/ui/echo/EchoSettings'
import OversightSection from '@/messaging/ui/oversight/OversightSection'
import RecordPage from '@/messaging/ui/oversight/RecordPage'
import { paginated, SAM, show, uuid } from './harness'

const URL = '/api/messaging/echo-oversight'
const AT = '2026-12-26T10:00:00.000Z'
const sam = { id: SAM.id, name: 'Sam', email: 'sam@example.test', avatarUrl: null }

function settings(on: boolean) {
  let now = on
  let notice = true
  const setting = () => ({ on: now, since: now ? AT : null, by: now ? 'Olivia' : null, notice })
  const fetch = stubFetch({
    [URL]: setting,
    [`PUT ${URL}`]: (init: RequestInit | undefined) => {
      const change = JSON.parse(String(init?.body))
      now = change.on
      notice = change.notice ?? notice
      return setting()
    },
    [`${URL}/people`]: { items: [{ person: sam, questions: 2, lastAt: AT }] },
  })
  renderWithProviders(<OversightSection />)
  const puts = () => fetch.mock.calls.filter(([, init]) => init?.method === 'PUT').length
  return { user: userEvent.setup(), puts }
}

afterEach(() => vi.unstubAllGlobals())

it('R2: the settings tab is there for owners only', () => {
  const tabs = (may: boolean) =>
    messagingUi.settingsTabs?.({
      can: (action, subject) => may && action === 'manage' && subject === 'EchoOversight',
    }) ?? []
  expect(tabs(true).map(t => t.id)).toContain('ask-echo')
  expect(tabs(false).map(t => t.id)).not.toContain('ask-echo')
})

it('one page holds the choices about Echo, and an admin is not shown the owners’ one', async () => {
  stubFetch({
    [URL]: { on: false, since: null, by: null, notice: true },
    '/api/messaging/chat-facts': { available: true, on: true, mayChange: true },
    '/api/messaging/noticing': {
      available: true,
      workspace: {
        home: true,
        decisions: true,
        earlierAnswers: true,
        answerSureness: 'balanced',
        answersADay: 20,
        mayChange: true,
      },
      mine: { home: true, earlierAnswers: true },
    },
  })
  const switches = async (count: number) => {
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(count))
    return screen.getAllByRole('checkbox').map(box => box.id)
  }
  const { unmount } = renderWithProviders(<EchoSettings facts noticing oversight />)
  expect(await switches(5)).toEqual([
    'chat-facts',
    'noticing-home-workspace',
    'noticing-decisions',
    'noticing-answers',
    'echo-oversight',
  ])
  unmount()
  renderWithProviders(<EchoSettings facts noticing oversight={false} />)
  expect(await switches(4)).not.toContain('echo-oversight')
})

it('R3: turning it on says that everyone is told, and that nothing before is shown', async () => {
  const { user, puts } = settings(false)
  await user.click(await screen.findByRole('checkbox', { name: /Owners can read/ }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent(/Every member gets an email.*nothing from before/)
  expect(puts()).toBe(0)
  await user.click(within(dialog).getByRole('button', { name: 'Turn on' }))
  expect(await screen.findByText(/turned on by Olivia/)).toBeVisible()
  expect(await screen.findByRole('list', { name: 'People who have asked' })).toBeVisible()
})

const entry = (n: number, kind: string, body: string, messageId = uuid(n)) => ({
  id: uuid(n + 500),
  messageId,
  kind,
  body,
  mentions: [],
  at: AT,
})

function record() {
  const fetch = stubFetch({
    [`${URL}/people/${sam.id}`]: paginated(
      [
        { id: uuid(5), entries: [entry(5, 'question', '')] },
        {
          id: uuid(8),
          entries: [entry(9, 'question', 'and the shed?'), entry(10, 'answer', 'No.')],
        },
        {
          id: uuid(1),
          entries: [
            entry(1, 'question', 'Where is the *key*?'),
            entry(2, 'answer', 'Under the mat.'),
            entry(3, 'edit', 'Where is the *spare* key?', uuid(1)),
          ],
        },
      ],
      { person: sam }
    ),
  })
  renderWithProviders(
    <Routes>
      <Route path="/ask-echo/of/:userId" element={<RecordPage />} />
    </Routes>,
    { route: `/ask-echo/of/${sam.id}` }
  )
  return { fetch, user: userEvent.setup() }
}

it('R1: a person who asked is a link to their Ask Echo', async () => {
  settings(true)
  expect(await screen.findByRole('link', { name: /Sam.*2 questions/ })).toHaveAttribute(
    'href',
    `/ask-echo/of/${sam.id}`
  )
})

it('R1: it looks as their own does: formatted, a thread beside it, oldest at the top', async () => {
  const { user } = record()
  const list = await screen.findByRole('list', { name: 'Messages' })
  expect(list).toHaveTextContent(/spare key\?.*Asked before owners could read it.*Files only/)
  expect(within(list).getByText('spare').tagName).toBe('STRONG')
  expect(list).toHaveTextContent('Before it was changed: Where is the key?')
  await user.click(within(list).getByRole('button', { name: /1 reply/ }))
  const thread = await screen.findByRole('complementary', { name: 'Thread' })
  expect(within(thread).getByRole('list', { name: 'Replies' })).toHaveTextContent(
    /Echo.*Under the mat\./
  )
  await user.click(within(thread).getByRole('button', { name: 'Close thread' }))
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
})

it('R1: it can only be read', async () => {
  const { fetch } = record()
  await screen.findByRole('list', { name: 'Messages' })
  expect(screen.getByText(/Only they can write here/)).toBeVisible()
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  for (const name of [/reaction/i, /edit/i, /delete/i, /clear/i, /Reply in thread/])
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  expect(fetch.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true)
})

it('the line in Ask Echo is hidden by a switch of its own, there only while it is on', async () => {
  const { user, puts } = settings(true)
  const line = await screen.findByRole('checkbox', { name: 'Say so in Ask Echo' })
  expect(line).toBeChecked()
  await user.click(line)
  await vi.waitFor(() => expect(line).not.toBeChecked())
  expect(puts()).toBe(1)
  expect(screen.getByRole('checkbox', { name: /Owners can read/ })).toBeChecked()
})

it('R1: turning it off says the records are deleted, and takes them off the page', async () => {
  const { user, puts } = settings(true)
  await screen.findByRole('list', { name: 'People who have asked' })
  await user.click(screen.getByRole('checkbox', { name: /Owners can read/ }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent(/recorded so far is deleted/)
  await user.click(within(dialog).getByRole('button', { name: 'Turn off and delete' }))
  await vi.waitFor(() =>
    expect(screen.queryByRole('list', { name: 'People who have asked' })).not.toBeInTheDocument()
  )
  expect(puts()).toBe(1)
})

it.each([true, undefined])('R3: Ask Echo says when owners can read it (%s)', async ownersRead => {
  show({ props: { kind: 'dm', name: null, people: [], withEcho: true, ownersRead } })
  await screen.findByRole('combobox', { name: 'Ask Echo a question' })
  const line = screen.queryByText(/This workspace’s owners can read what you ask here/)
  expect(Boolean(line)).toBe(Boolean(ownersRead))
})
