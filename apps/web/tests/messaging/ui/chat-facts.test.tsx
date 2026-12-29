/** Facts kept from public channels: the admins' switch, what members are told, and where a fact leads. */
import { saidPath } from '@rocketflare/kit-contracts/ai/knowledge-facts'
import { sourceFromFact } from '@rocketflare/kit-sdk/ui-kit'
import { renderWithProviders, stubFetch } from '@rocketflare/kit-testkit/integration'
import { CHAT_FACTS_NOTICE, CHAT_FACTS_OFF_WARNING } from '@rocketflare/shared/pause-reading/index'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { messagingUi } from '@/messaging/ui'
import ChatFactsSection from '@/messaging/ui/facts/ChatFactsSection'
import { FactsLine, FactsNotice } from '@/messaging/ui/facts/FactsNotice'
import SaidPage from '@/messaging/ui/facts/SaidPage'
import { uuid } from './harness'

const URL = '/api/messaging/chat-facts'

function stub(over: object = {}) {
  let now = { available: true, on: true, mayChange: true, ...over }
  const fetch = stubFetch({
    [URL]: () => now,
    [`PUT ${URL}`]: (init: RequestInit | undefined) => {
      now = { ...now, ...JSON.parse(String(init?.body)) }
      return now
    },
  })
  return { puts: () => fetch.mock.calls.filter(([, init]) => init?.method === 'PUT').length }
}

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

it('R3: the switch is there for those who may turn it', () => {
  const tabs = (may: boolean) =>
    messagingUi.settingsTabs?.({
      can: (action, subject) => may && action === 'manage' && subject === 'ChatFacts',
    }) ?? []
  expect(tabs(true).map(t => t.id)).toContain('ask-echo')
  expect(tabs(false).map(t => t.id)).not.toContain('ask-echo')
})

it('R3: turning it off says what is deleted, and waits for a yes', async () => {
  const { puts } = stub()
  const user = userEvent.setup()
  renderWithProviders(<ChatFactsSection />)
  const toggle = await screen.findByRole('checkbox', { name: /keeps facts from public channels/ })
  expect(toggle).toBeChecked()
  await user.click(toggle)
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent(CHAT_FACTS_OFF_WARNING)
  expect(puts()).toBe(0)
  await user.click(within(dialog).getByRole('button', { name: 'Turn off and delete' }))
  await waitFor(() => expect(toggle).not.toBeChecked())
  await user.click(toggle)
  await waitFor(() => expect(toggle).toBeChecked())
})

it('R3: a public channel tells its members, until they have read it', async () => {
  stub({ mayChange: false })
  const user = userEvent.setup()
  const { unmount } = renderWithProviders(<FactsNotice kind="public" />)
  expect(await screen.findByText(CHAT_FACTS_NOTICE)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Got it' }))
  expect(screen.queryByText(CHAT_FACTS_NOTICE)).toBeNull()
  unmount()
  // Its settings go on saying it.
  renderWithProviders(
    <>
      <FactsNotice kind="public" />
      <FactsLine kind="public" />
    </>
  )
  expect(await screen.findAllByText(CHAT_FACTS_NOTICE)).toHaveLength(1)
})

it.each([
  ['private', {}],
  ['dm', {}],
  ['public', { on: false }],
  ['public', { available: false }],
] as const)(
  'R2: nothing is said in a %s conversation where nothing is kept (%o)',
  async (kind, over) => {
    stub(over)
    renderWithProviders(
      <>
        <FactsLine kind={kind} />
        <p>Here</p>
      </>
    )
    await screen.findByText('Here')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(screen.queryByText(CHAT_FACTS_NOTICE)).toBeNull()
  }
)

const Where = () => {
  const { pathname, search } = useLocation()
  return <p>{pathname + search}</p>
}
const said = (route: string) =>
  renderWithProviders(
    <Routes>
      <Route path="/said/:factId" element={<SaidPage />} />
      <Route path="/channels/:id" element={<Where />} />
    </Routes>,
    { route }
  )

it('R1: a fact from chat leads to its message, and one from a document to that', async () => {
  const source = {
    documentId: uuid(1),
    documentTitle: '#general',
    chunkId: null,
    charStart: 4,
    charEnd: 9,
    quote: 'words',
  }
  expect(sourceFromFact({ ...source, kind: 'chat' }, null, uuid(2)).to).toBe(saidPath(uuid(2)))
  expect(sourceFromFact({ ...source, kind: 'upload' }, null, uuid(2)).to).toContain(uuid(1))
  stubFetch({
    [`${URL}/source/${uuid(2)}`]: {
      channelId: uuid(3),
      messageId: uuid(4),
      rootId: uuid(5),
      seq: 7,
    },
  })
  said(saidPath(uuid(2)))
  expect(await screen.findByText(`/channels/${uuid(3)}?thread=${uuid(5)}&message=7`)).toBeVisible()
})

it('R1: says so where the message is gone', async () => {
  stubFetch({
    [`${URL}/source/${uuid(2)}`]: () =>
      new Response(JSON.stringify({ error: 'Message not found', statusCode: 404 }), {
        status: 404,
      }),
  })
  said(saidPath(uuid(2)))
  expect(await screen.findByRole('heading')).toBeVisible()
})
