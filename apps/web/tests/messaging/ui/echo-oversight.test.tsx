/** Settings → Ask Echo for owners, and what a member is told in Ask Echo. */
import { renderWithProviders, stubFetch } from '@rocketflare/kit-testkit/integration'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { messagingUi } from '@/messaging/ui'
import OversightSection from '@/messaging/ui/oversight/OversightSection'
import { paginated, SAM, show, uuid } from './harness'

const URL = '/api/messaging/echo-oversight'
const AT = '2026-12-26T10:00:00.000Z'
const sam = { id: SAM.id, name: 'Sam', email: 'sam@example.test', avatarUrl: null }

function settings(on: boolean) {
  let now = on
  const setting = () => ({ on: now, since: now ? AT : null, by: now ? 'Olivia' : null })
  const fetch = stubFetch({
    [URL]: setting,
    [`PUT ${URL}`]: (init: RequestInit | undefined) => {
      now = JSON.parse(String(init?.body)).on
      return setting()
    },
    [`${URL}/people`]: { items: [{ person: sam, questions: 2, lastAt: AT }] },
    [`${URL}/people/${sam.id}`]: paginated([
      {
        id: uuid(1),
        entries: [
          { id: uuid(2), kind: 'question', text: 'Where is the key?', at: AT },
          { id: uuid(3), kind: 'edit', text: 'Where is the spare key?', at: AT },
          { id: uuid(4), kind: 'answer', text: 'Under the mat.', at: AT },
        ],
      },
      { id: uuid(5), entries: [{ id: uuid(6), kind: 'question', text: '', at: AT }] },
    ]),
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
  expect(tabs(true).map(t => t.label)).toEqual(['Ask Echo'])
  expect(tabs(false)).toEqual([])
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

it('R1: a person’s questions, edits and answers are read by thread', async () => {
  const { user } = settings(true)
  await user.click(await screen.findByRole('button', { name: /Sam.*2 questions/ }))
  const threads = await screen.findByRole('list', { name: 'Threads of Sam' })
  expect(threads).toHaveTextContent(
    /Where is the key\?.*changed the question to.*spare key\?.*Echo.*Under the mat\./
  )
  expect(threads).toHaveTextContent('Files only, which are not kept here')
  await user.click(screen.getByRole('button', { name: 'Everyone' }))
  expect(await screen.findByRole('list', { name: 'People who have asked' })).toBeVisible()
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
