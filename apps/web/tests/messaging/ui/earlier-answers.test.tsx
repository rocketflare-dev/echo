/** A question that was answered before, shown to its asker alone. */
import { errorResponse, IDS, type RouteTable } from '@rocketflare/kit-testkit/integration'
import {
  type EarlierAnswer,
  MESSAGING_EARLIER_ANSWERS_ENTITY,
} from '@rocketflare/shared/answered-before/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API, BASE, body, channel, message, messages, mine, SAM, show, uuid } from './harness'

afterEach(() => vi.unstubAllGlobals())

const URL_ = `${BASE}/earlier-answers`
const HELP = uuid(900_002)

const found = (seq: number, patch: Partial<EarlierAnswer['answer']> = {}): EarlierAnswer => ({
  messageId: uuid(seq),
  answer: {
    channelId: HELP,
    messageId: uuid(800),
    rootId: null,
    seq: 8,
    author: SAM,
    text: 'Support writes to them, a week ahead.',
    sentAt: new Date(Date.UTC(2025, 10, 3)),
    ...patch,
  },
})

function server(items: EarlierAnswer[]) {
  const held = { items }
  const routes: RouteTable = {
    [`GET ${URL_}`]: () => ({ items: held.items }),
    [`PUT ${API}/earlier-answers/${uuid(2)}`]: () => new Response(null, { status: 204 }),
    [`GET ${API}/channels`]: { items: [channel(), channel({ id: HELP, name: 'support' })] },
  }
  return { held, routes }
}

const items = [mine(1), mine(2), message(3)]
const boxes = () => screen.queryAllByRole('complementary', { name: /This was answered before/ })
const box = () => screen.findByRole('complementary', { name: /This was answered before/ })

describe('an earlier answer', () => {
  it('R4: stands under the question it answers, and says only the asker sees it', async () => {
    const { routes } = server([found(2)])
    const { sent } = show({ items, routes })
    const shown = await box()
    expect(shown.closest('li')).toHaveTextContent('message 2')
    expect(boxes()).toHaveLength(1)
    expect(shown).toHaveTextContent('Only you see this.')
    expect(shown).toHaveTextContent('Sam Other')
    expect(shown).toHaveTextContent('Support writes to them, a week ahead.')
    await waitFor(() => expect(shown).toHaveTextContent('#support'))
    expect(within(shown).getByRole('link', { name: 'Open the earlier answer' })).toHaveAttribute(
      'href',
      `/channels/${HELP}?message=8`
    )
    expect(sent('GET', URL_)).toHaveLength(1)
  })

  it('R4: never under somebody else’s message, or once the question has a reply', async () => {
    const answered = mine(1, {
      thread: {
        replyCount: 1,
        lastSeq: 1,
        lastReplyAt: new Date(),
        repliers: [],
        unread: false,
      },
    })
    const { routes } = server([found(1), found(3)])
    const { sent } = show({ items: [answered, mine(2), message(3)], routes })
    await messages()
    await waitFor(() => expect(sent('GET', URL_)).toHaveLength(1))
    expect(boxes()).toHaveLength(0)
  })

  it.each([
    ['Helped', 'helped'],
    ['Not helpful', 'not_helpful'],
    ['Close earlier answer', 'closed'],
  ])('R5: %s judges it and it goes at once', async (name, verdict) => {
    const { routes } = server([found(2)])
    const { sent, user } = show({ items, routes })
    await user.click(within(await box()).getByRole('button', { name }))
    await waitFor(() => expect(boxes()).toHaveLength(0))
    await waitFor(() => expect(sent('PUT', `${API}/earlier-answers/${uuid(2)}`)).toHaveLength(1))
    expect(body(sent('PUT', `${API}/earlier-answers/${uuid(2)}`)[0]?.[1])).toEqual({ verdict })
  })

  it('R6: arrives with the nudge, with no request for a message', async () => {
    const { held, routes } = server([])
    const { queryClient, sent } = show({ items, routes })
    await messages()
    await waitFor(() => expect(sent('GET', URL_)).toHaveLength(1))
    held.items = [found(2)]
    await act(() => queryClient.invalidateQueries({ queryKey: [MESSAGING_EARLIER_ANSWERS_ENTITY] }))
    expect(await box()).toBeInTheDocument()
    expect(sent('GET', URL_)).toHaveLength(2)
  })

  it('R5: a failure shows nothing', async () => {
    const { sent } = show({ items, routes: { [`GET ${URL_}`]: () => errorResponse(500, 'broke') } })
    await messages()
    await waitFor(() => expect(sent('GET', URL_)).toHaveLength(1))
    expect(boxes()).toHaveLength(0)
    expect(screen.queryByText('broke')).not.toBeInTheDocument()
  })

  it.each<[string, Partial<Channel>, 'guest' | 'member']>([
    ['a private channel', { kind: 'private', name: 'deals' }, 'member'],
    ['a direct message', { kind: 'dm', name: null, people: [SAM] }, 'member'],
    ['a guest', { kind: 'private', name: 'deals', guestIds: [IDS.user] }, 'guest'],
  ])('R4: is not asked for in %s', async (_where, props, role) => {
    const { routes } = server([found(2)])
    const { sent } = show({ items, routes, props, role })
    await messages()
    await screen.findByText('message 3')
    expect(sent('GET', URL_)).toHaveLength(0)
    expect(boxes()).toHaveLength(0)
  })
})
