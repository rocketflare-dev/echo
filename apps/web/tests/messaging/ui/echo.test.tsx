/** @echo on screen: offering it, its mention, and the messages it writes. */

import {
  jsonResponse,
  makeSession,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import type { Message } from '@rocketflare/shared/messages/index'
import { MESSAGING_ECHO_STEPS_ENTITY } from '@rocketflare/shared/messaging/index'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AlwaysAllowed } from '@/messaging/ui/echo/AlwaysAllowed'
import { EchoWorking, WORKING_LINE_MS, WORKING_LINES } from '@/messaging/ui/echo/EchoWorking'
import { takeSteps } from '@/messaging/ui/echo/steps'
import {
  API,
  BASE,
  body,
  CHANNEL,
  message,
  messages,
  mine,
  paginated,
  place,
  reply,
  rootWith,
  SAM,
  said,
  show,
  thread,
  typeIn,
  uuid,
  write,
} from './harness'

afterEach(() => vi.unstubAllGlobals())

type State = NonNullable<Message['echo']>['state']
type Sources = NonNullable<Message['echo']>['sources']

const echoed = (n: number, state: State, patch: Partial<Message> = {}, sources: Sources = []) =>
  reply(n, {
    author: null,
    body: state === 'thinking' ? '' : `echo ${state}`,
    echo: { state, sources },
    ...patch,
  })

const source = (n: number, patch: Partial<Sources[number]> = {}): Sources[number] => ({
  id: uuid(700 + n),
  channelId: CHANNEL,
  channelName: 'general',
  rootId: null,
  seq: n,
  ...patch,
})

const sendRoute = {
  [`POST ${BASE}/messages`]: (init: RequestInit | undefined) => {
    const { clientId, body: text } = body(init)
    return jsonResponse({ ...mine(5, { clientId, body: text }), notInChannel: [] }, 201)
  },
}

const box = (name = 'Message #general') => screen.findByRole('combobox', { name })
const type = (field: HTMLElement, value: string) => write(field, value)
/** As a person types it, one character at a time. */
const typeOut = (field: HTMLElement, value: string) => {
  for (let i = 1; i <= value.length; i++) type(field, value.slice(0, i))
}
const openThread = (replies: Message[], props = {}) =>
  show({
    route: `/channels/${CHANNEL}?thread=${uuid(1)}`,
    items: [rootWith(replies.length)],
    replies,
    props,
  })
/** Enter waits while a name is still being looked for, so it is pressed until the message goes. */
const sentBody = async (field: HTMLElement, sent: ReturnType<typeof show>['sent']) => {
  await waitFor(() => {
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(sent('POST', `${BASE}/messages`)).toHaveLength(1)
  })
  return body(sent('POST', `${BASE}/messages`)[0]?.[1]).body
}

describe('asking Echo', () => {
  it('R4 @ offers Echo first, says what it does, and Enter picks it by keyboard', async () => {
    const { sent } = show({ routes: sendRoute })
    const field = await box()
    type(field, '@ec')
    const option = await screen.findByRole('option', { name: /@Echo/ })
    expect(screen.getAllByRole('option')[0]).toBe(option)
    expect(option).toHaveTextContent('answers here from past conversations')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(said(field)).toBe('@Echo ')
    expect(await sentBody(field, sent)).toBe('<@echo> ')
  })

  it('R4 @echo typed out and followed on asks Echo without choosing it', async () => {
    const { sent } = show({ routes: sendRoute })
    const field = await box()
    typeOut(field, '@echo what did we decide?')
    expect(await sentBody(field, sent)).toBe('<@echo> what did we decide?')
  })

  it('R4 @echo after Esc, or inside an address, stays words', async () => {
    const { sent } = show({ routes: sendRoute })
    const field = await box()
    typeOut(field, '@ec')
    fireEvent.keyDown(field, { key: 'Escape' })
    typeIn(field, 'ho and me@echo ok')
    expect(await sentBody(field, sent)).toBe('@echo and me@echo ok')
  })

  it('R7 Echo is offered in a direct message and in a thread', async () => {
    openThread([], { kind: 'dm', name: null, people: [{ ...SAM }] })
    const panel = await thread()
    const field = await within(panel).findByRole('combobox', { name: 'Reply in thread' })
    type(field, '@')
    expect(await within(panel).findByRole('option', { name: /@Echo/ })).toBeInTheDocument()
    fireEvent.blur(field)
    const main = screen.getByRole('combobox', { name: /^Message / })
    type(main, '@')
    expect(await screen.findByRole('option', { name: /@Echo/ })).toBeInTheDocument()
  })

  it('R9 is not offered where the workspace has turned Ask Echo off', async () => {
    const { sent } = show({ routes: sendRoute, session: { domains: ['messaging'] } })
    const field = await box()
    typeOut(field, '@echo ')
    expect(screen.queryByRole('option', { name: /@Echo/ })).not.toBeInTheDocument()
    expect(await sentBody(field, sent)).toBe('@echo ')
  })

  it('draws the token as a mention, and an edit does not offer Echo', async () => {
    show({ items: [mine(1, { body: '<@echo> hello' })] })
    const list = await messages()
    const chip = within(list).getByText('@Echo')
    expect(chip).toHaveAttribute('data-mention', 'other')
    fireEvent.click(within(list).getByRole('button', { name: 'Edit message' }))
    const field = screen.getByRole('combobox', { name: 'Edit your message' })
    expect(said(field)).toBe('@Echo hello')
    type(field, '@')
    expect(screen.queryByRole('option', { name: /answers here/ })).not.toBeInTheDocument()
  })
})

describe("Echo's messages", () => {
  it('carry its name, its own picture and the Assistant label, and no Edit', async () => {
    openThread([echoed(2, 'answered')])
    const panel = await thread()
    const row = (await within(panel).findByText('echo answered')).closest('li') as HTMLElement
    expect(within(row).getByText('Echo')).toBeInTheDocument()
    expect(within(row).getByText('Assistant')).toBeInTheDocument()
    expect(row.querySelector('[data-echo-avatar]')).not.toBeNull()
    expect(row.querySelector('.person-avatar')).toBeNull()
    expect(screen.queryByText('Someone who left')).not.toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: 'Edit message' })).not.toBeInTheDocument()
  })

  it('R4 show a line while Echo works, said to screen readers, then the answer', async () => {
    const thinking = echoed(2, 'thinking')
    const { nudge } = openThread([thinking])
    const panel = await thread()
    const line = await within(panel).findByText('Echo is looking for an answer…')
    expect(line.closest('[role="status"]')).not.toBeNull()
    const icon = line.parentElement?.querySelector('[aria-hidden="true"] svg')
    expect(icon).toHaveClass('motion-safe:animate-pulse')
    await nudge(echoed(2, 'answered', { rev: 99 }))
    expect(await within(panel).findByText('echo answered')).toBeInTheDocument()
    expect(within(panel).getByText('Echo has replied: echo answered')).toBeInTheDocument()
    expect(within(panel).queryByText('Echo is looking for an answer…')).not.toBeInTheDocument()
  })

  it('R1 link to their sources under the answer, and links in the text open', async () => {
    openThread([
      echoed(2, 'answered', { body: 'See https://example.test/plan' }, [
        source(3),
        source(4),
        source(5, { channelName: null, channelId: uuid(900_002), rootId: uuid(6) }),
      ]),
    ])
    const panel = await thread()
    const list = await within(panel).findByRole('list', { name: 'Sources' })
    const links = within(list).getAllByRole('link')
    expect(links.map(a => [a.textContent, a.getAttribute('href')])).toEqual([
      ['general (1)', `/channels/${CHANNEL}?message=3`],
      ['general (2)', `/channels/${CHANNEL}?message=4`],
      ['Direct message', `/channels/${uuid(900_002)}?thread=${uuid(6)}&message=5`],
    ])
    expect(within(panel).getByRole('link', { name: 'https://example.test/plan' })).toHaveAttribute(
      'target',
      '_blank'
    )
  })

  it('R4: what was kept links to where it can be corrected', async () => {
    const kept = [{ type: 'ask-echo.customer', id: uuid(810), name: 'Kestrel' }]
    openThread([echoed(2, 'answered', { echo: { state: 'answered', sources: [], kept } })])
    const list = await within(await thread()).findByRole('list', { name: /correct what was kept/ })
    expect(within(list).getByRole('link', { name: 'Kestrel' })).toHaveAttribute(
      'href',
      `/knowledge/entities/ask-echo.customer/${uuid(810)}`
    )
  })

  it('R1: link to the documents they came from, beside the messages', async () => {
    const documents = [{ id: uuid(800), title: 'Pricing 2027' }]
    openThread([
      echoed(2, 'answered', { echo: { state: 'answered', sources: [source(3)], documents } }),
      echoed(4, 'answered', { echo: { state: 'answered', sources: [], documents } }),
    ])
    const lists = await within(await thread()).findAllByRole('list', { name: 'Sources' })
    const links = lists.map(list =>
      within(list)
        .getAllByRole('link')
        .map(a => [a.textContent, a.getAttribute('href')])
    )
    const document = ['Pricing 2027', `/documents/${uuid(800)}`]
    expect(links).toEqual([[['general', `/channels/${CHANNEL}?message=3`], document], [document]])
  })

  it('R10 say plainly that the limit was reached, or that it failed, with no sources', async () => {
    openThread([
      echoed(2, 'limit', { body: 'Echo has reached its limit for today.' }, [source(3)]),
      echoed(4, 'failed', { body: 'Echo could not answer this.' }),
    ])
    const panel = await thread()
    expect(
      await within(panel).findByText('Echo has reached its limit for today.')
    ).toBeInTheDocument()
    expect(within(panel).getByText('Echo could not answer this.')).toBeInTheDocument()
    expect(within(panel).queryByRole('list', { name: 'Sources' })).not.toBeInTheDocument()
  })

  it('are named in the Mentions list, never as someone who left', async () => {
    show({
      route: '/mentions',
      routes: {
        [`GET ${API}/mentions`]: paginated(
          [
            {
              channel: place,
              message: message(2, { author: null, echo: { state: 'thinking', sources: [] } }),
              viaChannel: false,
              unread: false,
            },
          ],
          { unreadCount: 0 }
        ),
      },
    })
    const list = await screen.findByRole('list', { name: 'Mentions' })
    expect(within(list).getByText('Echo')).toBeInTheDocument()
    expect(within(list).getByText('Assistant')).toBeInTheDocument()
    expect(within(list).getByText('Echo is looking for an answer…')).toBeInTheDocument()
  })
})

it('formats an answer as any message', async () => {
  openThread([echoed(1, 'answered', { body: '*Friday* it is:\n- one\n- two' })])
  const aside = await thread()
  expect((await within(aside).findByText('Friday')).tagName).toBe('STRONG')
  expect(within(aside).getByText('two').closest('li')?.parentElement?.tagName).toBe('UL')
})

it('shows the asker what it is doing, and stops when told to', async () => {
  const working = echoed(1, 'thinking', {
    echo: { state: 'thinking', sources: [], mayStop: true },
  })
  const stopped = echoed(1, 'failed', { rev: 90, body: 'Stopped before Echo finished.' })
  const view = show({
    route: `/channels/${CHANNEL}?thread=${uuid(1)}`,
    items: [rootWith(1)],
    replies: [working],
    routes: { [`POST ${BASE}/messages/${working.id}/stop`]: () => jsonResponse(stopped) },
  })
  const aside = await thread()
  const stop = await within(aside).findByRole('button', { name: 'Stop Echo' })
  const hear = (steps: object[]) =>
    act(async () => {
      takeSteps(
        {
          type: 'entity.changed',
          payload: { entity: MESSAGING_ECHO_STEPS_ENTITY, messageId: working.id, steps },
        },
        { queryClient: view.queryClient }
      )
    })
  await hear([{ n: 1, text: 'Fling: list sites', done: false }])
  const list = await within(aside).findByRole('list', { name: 'What Echo is doing' })
  expect(list).toHaveTextContent(/^Fling: list sites$/)
  await hear([
    { n: 1, text: 'Fling: list sites', done: true },
    { n: 2, text: 'Searching messages for “site”', done: false },
  ])
  await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(2))
  expect(list).toHaveTextContent('(done)')
  fireEvent.click(stop)
  expect(await within(aside).findByText('Stopped before Echo finished.')).toBeVisible()
  expect(within(aside).queryByRole('list', { name: 'What Echo is doing' })).toBeNull()
})

it('counts up what it has spent while it works, and ends on the true amount', async () => {
  const working = echoed(1, 'thinking')
  const view = openThread([working])
  const aside = await thread()
  await within(aside).findByText(/looking for an answer/)
  expect(within(aside).queryByText(/tokens/)).toBeNull()
  const hear = (tokens: number, costMicrocents: number) =>
    act(async () => {
      takeSteps(
        {
          type: 'entity.changed',
          payload: {
            entity: MESSAGING_ECHO_STEPS_ENTITY,
            messageId: working.id,
            steps: [],
            spent: { tokens, costMicrocents },
          },
        },
        { queryClient: view.queryClient }
      )
    })
  await hear(9000, 300_000)
  const slow = { timeout: 4000 }
  expect(await within(aside).findByText('$0.0030 · 9k tokens', {}, slow)).toBeInTheDocument()
  await hear(149_080, 4_590_000)
  expect(await within(aside).findByText('$0.0459 · 149k tokens', {}, slow)).toBeInTheDocument()
})

it('has no Stop for anyone else', async () => {
  openThread([echoed(1, 'thinking')])
  await within(await thread()).findByText(/looking for an answer/)
  expect(screen.queryByRole('button', { name: 'Stop Echo' })).toBeNull()
})

it('says something new every few seconds while it works, and only one plain thing aloud', () => {
  vi.useFakeTimers()
  try {
    const { container } = render(<EchoWorking messageId={uuid(1)} />)
    const shown = () => container.querySelector('[aria-hidden="true"]')
    const seen = new Set<string>()
    const icons = new Set<string>()
    for (const _ of WORKING_LINES) {
      seen.add(shown()?.textContent ?? '')
      icons.add(shown()?.querySelector('path')?.getAttribute('d') ?? '')
      expect(screen.getByText('Echo is looking for an answer…')).toBeInTheDocument()
      act(() => vi.advanceTimersByTime(WORKING_LINE_MS))
    }
    expect(seen).toEqual(new Set(WORKING_LINES.map(line => line.words)))
    expect(icons.size).toBe(WORKING_LINES.length)
  } finally {
    vi.useRealTimers()
  }
})

it('lists what Echo does for them without asking, and asks again once told to', async () => {
  const path = '/api/messaging/echo-always'
  const id = uuid(7)
  let items = [{ id, label: 'Web search', service: null, since: '2026-12-27T07:00:00.000Z' }]
  stubFetch({
    [path]: () => ({ items }),
    [`DELETE ${path}/${id}`]: () => {
      items = []
      return new Response(null, { status: 204 })
    },
  })
  renderWithProviders(<AlwaysAllowed />, { session: makeSession() })
  fireEvent.click(await screen.findByRole('button', { name: 'Ask me again: Web search' }))
  await waitFor(() => expect(screen.queryByText('Web search')).toBeNull())
})

describe('an answer from a connected service', () => {
  const ASK = {
    id: 'call-1',
    question: 'Create an event on Team Calendar?',
    details: [{ name: 'title', value: 'Catch up' }],
  }
  const answerPath = `${BASE}/messages/${reply(1).id}/answer`

  it('says only the asker sees it, and what it used', async () => {
    openThread([
      echoed(1, 'answered', {
        echo: {
          state: 'answered',
          sources: [],
          privateTo: { mine: true, name: 'Ann' },
          services: ['Team Calendar', 'Linear'],
        },
      }),
    ])
    const aside = await thread()
    expect(await within(aside).findByText('Only you can see this')).toBeInTheDocument()
    expect(within(aside).getByText('Used Team Calendar and Linear')).toBeInTheDocument()
  })

  it('says what it cost and how many tokens it took', async () => {
    const spent = (tokens: number, costMicrocents: number | null) => ({
      echo: { state: 'answered' as const, sources: [], spent: { tokens, costMicrocents } },
    })
    openThread([
      echoed(1, 'answered', spent(28_104, 1_260_000)),
      echoed(2, 'answered', spent(950, null)),
    ])
    const aside = await thread()
    expect(await within(aside).findByText('$0.0126 · 28k tokens')).toBeInTheDocument()
    expect(within(aside).getByText('950 tokens')).toBeInTheDocument()
  })

  it('is shown to the channel once the asker says so twice', async () => {
    const mine = echoed(1, 'answered', {
      echo: { state: 'answered', sources: [], privateTo: { mine: true, name: 'Ann' } },
    })
    const path = `${BASE}/messages/${reply(1).id}/show`
    const { sent } = show({
      route: `/channels/${CHANNEL}?thread=${uuid(1)}`,
      items: [rootWith(1)],
      replies: [mine],
      routes: {
        [`POST ${path}`]: () =>
          jsonResponse({ ...mine, rev: mine.rev + 1, echo: { state: 'answered', sources: [] } }),
      },
    })
    const aside = await thread()
    fireEvent.click(await within(aside).findByRole('button', { name: 'Show to channel' }))
    expect(sent('POST', path)).toHaveLength(0)
    const sure = await screen.findByRole('dialog')
    fireEvent.click(within(sure).getByRole('button', { name: 'Show to channel' }))
    await waitFor(() => expect(within(aside).queryByText('Only you can see this')).toBeNull())
    expect(sent('POST', path)).toHaveLength(1)
  })

  it('claims no such thing to anyone else', async () => {
    openThread([
      echoed(1, 'answered', {
        body: 'Replied privately to Ann.',
        echo: { state: 'answered', sources: [], privateTo: { mine: false, name: 'Ann' } },
      }),
    ])
    const aside = await thread()
    expect(await within(aside).findByText('Replied privately to Ann.')).toBeInTheDocument()
    expect(within(aside).queryByText('Only you can see this')).toBeNull()
  })

  const QUESTION = {
    ...ASK,
    choices: [
      { value: 'all', label: 'Send invitations' },
      { value: 'none', label: 'Do not send' },
    ],
    decline: 'Go back',
  }
  it.each([
    ['Approve', ASK, { approve: true }],
    ['Always allow', { ...ASK, always: 'connection' as const }, { approve: true, always: true }],
    ['Cancel', ASK, { approve: false }],
    ['Send invitations', QUESTION, { approve: true, choice: 'all' }],
    ['Do not send', QUESTION, { approve: true, choice: 'none' }],
    ['Go back', QUESTION, { approve: false }],
  ])('shows what it would do or is asked, and %s answers it', async (name, ask, said) => {
    const asking = echoed(1, 'asking', {
      body: '',
      echo: { state: 'asking', sources: [], privateTo: { mine: true, name: 'Ann' }, ask },
    })
    const { sent } = show({
      route: `/channels/${CHANNEL}?thread=${uuid(1)}`,
      items: [rootWith(1)],
      replies: [asking],
      routes: {
        [`POST ${answerPath}`]: () => jsonResponse(echoed(1, 'thinking', { rev: asking.rev + 1 })),
      },
    })
    const card = await screen.findByRole('region', { name: 'Echo needs your approval' })
    expect(card).toHaveTextContent('Create an event on Team Calendar?')
    expect(card).toHaveTextContent('Catch up')
    fireEvent.click(within(card).getByRole('button', { name }))
    await waitFor(() => expect(sent('POST', answerPath)).toHaveLength(1))
    expect(body(sent('POST', answerPath)[0]?.[1])).toEqual({ askId: 'call-1', ...said })
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Echo needs your approval' })).toBeNull()
    )
  })
})
