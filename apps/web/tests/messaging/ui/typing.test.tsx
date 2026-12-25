/** "Sam is typing…": when it shows and goes, and how seldom a writer says so. */
import { IDS } from '@rocketflare/kit-testkit/integration'
import { MESSAGING_TYPING_ENTITY } from '@rocketflare/shared/messaging/index'
import { TYPING_AGAIN_MS, TYPING_SHOWN_MS } from '@rocketflare/shared/typing/index'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { messageKeys } from '@/messaging/ui/query-keys'
import { typingText } from '@/messaging/ui/typing/TypingLine'
import { takeTyping } from '@/messaging/ui/typing/typing'
import { BASE, CHANNEL, message, page, SAM, show, uuid } from './harness'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function open(props = {}) {
  const view = show({
    items: [message(1)],
    props,
    routes: { [`POST ${BASE}/typing`]: () => new Response(null, { status: 204 }) },
  })
  await screen.findByText('message 1')
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const { queryClient } = view
  const hear = (person: { id: string; name: string | null }, rootId: string | null = null) =>
    act(async () => {
      takeTyping(
        {
          type: 'entity.changed',
          payload: { entity: MESSAGING_TYPING_ENTITY, channelId: CHANNEL, rootId, person },
        },
        { queryClient, userId: IDS.user }
      )
    })
  const said = () =>
    view.fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/typing')).length
  return { ...view, hear, said }
}
const sam = { id: SAM.id, name: SAM.name }
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const line = () => screen.getByTestId('typing')

it('names who is writing here, until they stop', async () => {
  const { hear } = await open()
  await hear({ id: IDS.user, name: 'Me' })
  await hear(sam, uuid(1))
  expect(line()).toBeEmptyDOMElement()
  await hear(sam)
  await waitFor(() => expect(line()).toHaveTextContent('Sam Other is typing…'))
  await wait(TYPING_SHOWN_MS - 1000)
  await hear(sam)
  await wait(TYPING_SHOWN_MS - 1000)
  expect(line()).toHaveTextContent('Sam Other is typing…')
  await wait(1500)
  expect(line()).toBeEmptyDOMElement()
})

it('stops at their message, though word of the typing comes after it', async () => {
  const { hear, queryClient } = await open()
  await hear(sam)
  await waitFor(() => expect(line()).toHaveTextContent('Sam'))
  await act(async () => {
    queryClient.setQueryData(messageKeys.pages(CHANNEL), (held: { pages: object[] }) => ({
      ...held,
      pages: [page([message(1), message(2)])],
    }))
  })
  await waitFor(() => expect(line()).toBeEmptyDOMElement())
  await hear(sam)
  expect(line()).toBeEmptyDOMElement()
  await wait(2500)
  await hear(sam)
  await waitFor(() => expect(line()).toHaveTextContent('Sam'))
})

it('says so after a second, then seldom, and not for a word sent at once', async () => {
  const { said } = await open()
  const box = screen.getByRole('combobox', { name: 'Message #general' })
  const type = (value: string) => fireEvent.change(box, { target: { value } })
  type('ok')
  type('')
  await wait(1500)
  expect(said()).toBe(0)
  type('a')
  await wait(500)
  type('ab')
  expect(said()).toBe(0)
  await wait(600)
  expect(said()).toBe(1)
  type('abc')
  await wait(TYPING_AGAIN_MS)
  expect(said()).toBe(1)
  type('abcd')
  await wait(10)
  expect(said()).toBe(2)
})

it('says nothing to Echo', async () => {
  const { said } = await open({ withEcho: true, kind: 'dm', name: null })
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'what is new' } })
  await wait(1500)
  expect(said()).toBe(0)
  expect(screen.queryByTestId('typing')).not.toBeInTheDocument()
})

it('counts a crowd', () => {
  expect(typingText(['Ann', 'Ben'])).toBe('Ann and Ben are typing…')
  expect(typingText(['Ann', null, 'Cat'])).toBe('Ann, Someone and 1 other are typing…')
  expect(typingText(['Ann', 'Ben', 'Cat', 'Dan'])).toBe('Ann, Ben and 2 others are typing…')
})
