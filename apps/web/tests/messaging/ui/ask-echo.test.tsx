/** Ask Echo: the person's own conversation with it, drawn as the direct message it is. */
import { errorResponse, jsonResponse } from '@rocketflare/kit-testkit/integration'
import type { Message } from '@rocketflare/shared/messages/index'
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { messageKeys } from '@/messaging/ui/query-keys'
import {
  API,
  BASE,
  body,
  CHANNEL,
  channel,
  message,
  messages,
  mine,
  page,
  pressEnter,
  reply,
  show,
  thread,
  uuid,
  write,
} from './harness'

afterEach(() => vi.unstubAllGlobals())

const ECHO = { kind: 'dm' as const, name: null, people: [], withEcho: true }
const CLEAR = `${API}/direct-messages/echo/clear`
const QUESTION = 'What did we decide this week?'

const domainOff = () => errorResponse(404, 'Not found', 'domain_unavailable')

/** Sending saves the question, and its thread already holds Echo at work. */
function answering(replies: Message[]) {
  const saved = mine(5, { body: QUESTION })
  return {
    [`POST ${BASE}/messages`]: (init: RequestInit | undefined) => {
      const { clientId, body: text } = body(init)
      return jsonResponse({ ...saved, clientId, body: text, notInChannel: [] }, 201)
    },
    [`GET ${BASE}/messages/${saved.id}/thread`]: { ...page(replies), root: saved },
    [`POST ${BASE}/messages/${saved.id}/thread/read`]: () => new Response(null, { status: 204 }),
  }
}

const thinking = reply(6, {
  rootId: uuid(5),
  author: null,
  body: '',
  echo: { state: 'thinking', sources: [] },
})

const open = async (name = 'Ask Echo a question') => screen.findByRole('combobox', { name })

describe('the conversation with Echo', () => {
  it('R15 opens from its own path, headed as Echo, with no members, leaving or files', async () => {
    show({
      route: '/ask-echo',
      props: ECHO,
      routes: { [`POST ${API}/direct-messages/echo`]: channel(ECHO) },
    })
    expect(await screen.findByRole('heading', { name: 'Echo' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent(`/channels/${CHANNEL}`)
    expect(screen.getByText('Assistant')).toBeInTheDocument()
    expect(
      screen.getByText('Answers from the messages you can read. It can be wrong.')
    ).toBeInTheDocument()
    const field = await open()
    for (const name of ['Members', 'Leave', 'Attach files', 'Mention someone', 'Clear'])
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
    expect(screen.queryByTestId('file-input')).not.toBeInTheDocument()
    write(field, '@')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('R16 a question opens its thread, where Echo is at work and a follow-up is asked', async () => {
    const { sent } = show({ props: ECHO, routes: answering([thinking]) })
    const field = await open()
    write(field, QUESTION)
    pressEnter(field)
    const panel = await thread()
    expect(await within(panel).findByText('Echo is looking for an answer…')).toBeInTheDocument()
    expect(within(panel).getByRole('combobox', { name: 'Ask a follow-up' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent(`thread=${uuid(5)}`)
    expect(sent('POST', `${BASE}/messages`)).toHaveLength(1)
  })

  it('R16 on a touch screen the answer is in view: no box is written in until it is tapped', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    show({ props: ECHO, routes: answering([thinking]) })
    const field = await open()
    write(field, QUESTION)
    pressEnter(field)
    const panel = await thread()
    await within(panel).findByText('Echo is looking for an answer…')
    expect(document.activeElement?.tagName).not.toBe('TEXTAREA')
  })

  it('with a mouse the follow-up box is ready to write in', async () => {
    show({ props: ECHO, routes: answering([thinking]) })
    const field = await open()
    write(field, QUESTION)
    pressEnter(field)
    const panel = await thread()
    await waitFor(() =>
      expect(within(panel).getByRole('combobox', { name: 'Ask a follow-up' })).toHaveFocus()
    )
  })

  it('asked with @echo in a channel, its thread opens too', async () => {
    const { sent } = show({ routes: answering([thinking]) })
    const field = await screen.findByRole('combobox', { name: /^Message / })
    write(field, '@echo when is it?')
    pressEnter(field)
    expect(
      await within(await thread()).findByText('Echo is looking for an answer…')
    ).toBeInTheDocument()
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe('<@echo> when is it?')
  })

  it.each([
    ['a message that asks nobody', 'hello all', undefined],
    ['@echo while Ask Echo is off', '@echo when?', { domains: ['messaging'] }],
  ])('%s opens no thread', async (_, typed, session) => {
    const { sent } = show({ routes: answering([thinking]), ...(session && { session }) })
    const field = await screen.findByRole('combobox', { name: /^Message / })
    write(field, typed)
    // Enter waits while who `@echo` could mean is looked up.
    await act(async () => {
      await new Promise(done => setTimeout(done, 50))
    })
    pressEnter(field)
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    // Its answer has come: the row is no longer on its way.
    await act(async () => {
      await new Promise(done => setTimeout(done, 50))
    })
    expect(screen.queryByRole('complementary', { name: 'Thread' })).not.toBeInTheDocument()
  })

  it('R15 starts empty with three example questions, and choosing one sends it', async () => {
    const { sent, user } = show({ props: ECHO, routes: answering([thinking]) })
    const examples = await screen.findByRole('list', { name: 'Example questions' })
    expect(within(examples).getAllByRole('button')).toHaveLength(3)
    await user.click(within(examples).getByRole('button', { name: QUESTION }))
    await thread()
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe(QUESTION)
  })

  it('R15 Clear asks first, then closes the thread and shows the empty conversation', async () => {
    let held = [mine(1, { body: 'an old question' })]
    const { sent, user } = show({
      items: held,
      route: `/channels/${CHANNEL}?thread=${uuid(1)}`,
      props: ECHO,
      routes: {
        [`GET ${BASE}/messages`]: () => page(held),
        [`POST ${CLEAR}`]: () => {
          held = []
          return new Response(null, { status: 204 })
        },
      },
    })
    await thread()
    await user.click(await screen.findByRole('button', { name: 'Clear' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Your questions and its answers are deleted for good.')
    expect(sent('POST', CLEAR)).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: 'Clear' }))
    expect(await screen.findByRole('list', { name: 'Example questions' })).toBeInTheDocument()
    // The address changes as a transition, a render or so after.
    await waitFor(() => {
      expect(screen.getByTestId('location')).not.toHaveTextContent('thread=')
      expect(screen.queryByRole('complementary', { name: 'Thread' })).not.toBeInTheDocument()
      expect(screen.queryByText('an old question')).not.toBeInTheDocument()
    })
  })

  it('R15 a Clear that fails is said, and hides nothing', async () => {
    const { user } = show({
      items: [message(1, { body: 'an old question' })],
      props: ECHO,
      routes: { [`POST ${CLEAR}`]: () => errorResponse(500, 'Could not clear') },
    })
    await user.click(await screen.findByRole('button', { name: 'Clear' }))
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' })
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('Not cleared. Could not clear')
    expect(within(await messages()).getByText('an old question')).toBeInTheDocument()
  })

  it('R9 switched off while open, it is not there', async () => {
    show({
      props: ECHO,
      routes: { [`POST ${BASE}/messages`]: () => domainOff() },
    })
    const field = await open()
    write(field, 'anyone there?')
    pressEnter(field)
    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument()
  })

  it('R9 is not there where the workspace has it off, by its path or its address', async () => {
    show({ route: '/ask-echo', routes: { [`POST ${API}/direct-messages/echo`]: domainOff } })
    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument()
  })

  it('R1 marks a private source with its lock', async () => {
    const answered = reply(2, {
      author: null,
      body: 'It was Friday.',
      echo: {
        state: 'answered',
        sources: [
          { id: uuid(70), channelId: uuid(71), channelName: 'leads', rootId: null, seq: 3 },
        ],
      },
    })
    const root = mine(1, {
      thread: { replyCount: 1, lastSeq: 1, lastReplyAt: new Date(), repliers: [], unread: false },
    })
    show({
      route: `/channels/${CHANNEL}?thread=${root.id}`,
      items: [root],
      replies: [answered],
      routes: {
        [`GET ${API}/channels`]: {
          items: [channel({ id: uuid(71), name: 'leads', kind: 'private' })],
        },
        [`GET ${BASE}`]: channel(ECHO),
      },
    })
    const sources = await screen.findByRole('list', { name: 'Sources' })
    await waitFor(() =>
      expect(within(sources).getByRole('img', { name: 'Private channel' })).toBeInTheDocument()
    )
  })
})

describe('cleared in another tab', () => {
  it('R15 the open thread closes and the conversation starts again', async () => {
    let gone = false
    const root = mine(1, { body: 'an old question' })
    const { queryClient } = show({
      route: `/channels/${CHANNEL}?thread=${root.id}`,
      items: [root],
      props: ECHO,
      routes: {
        [`GET ${BASE}/messages`]: () => page(gone ? [] : [root]),
        [`GET ${BASE}/changes`]: () => ({ items: [], rev: gone ? 99 : 1, reset: gone }),
        [`GET ${BASE}/messages/${root.id}/thread`]: () =>
          gone ? errorResponse(404, 'Not found') : { ...page([]), root },
      },
    })
    await thread()
    await within(await thread()).findByText('an old question')
    gone = true
    await act(() => queryClient.invalidateQueries({ queryKey: messageKeys.changes(CHANNEL) }))
    expect(await screen.findByRole('list', { name: 'Example questions' })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Thread' })).not.toBeInTheDocument()
    )
  })
})
