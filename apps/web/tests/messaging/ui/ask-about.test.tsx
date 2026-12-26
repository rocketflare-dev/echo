/** Asking Echo about one message, and Echo's face under an original. */
import { errorResponse, jsonResponse } from '@rocketflare/kit-testkit/integration'
import type { About } from '@rocketflare/shared/ask-about/index'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BASE,
  body,
  CHANNEL,
  message,
  messages,
  mine,
  reply,
  rootWith,
  SAM,
  show,
  thread,
  uuid,
} from './harness'

afterEach(() => vi.unstubAllGlobals())

const ASK = { name: 'Ask Echo about this' }
const STOP = { name: 'Stop asking about this message' }
const open = `/channels/${CHANNEL}?thread=${uuid(1)}`

const sendRoute = {
  [`POST ${BASE}/messages`]: (init: RequestInit | undefined) => {
    const { clientId, body: text, rootId } = body(init)
    return jsonResponse(
      { ...mine(5, { clientId, body: text, rootId: rootId ?? null }), notInChannel: [] },
      201
    )
  },
}

const replyBox = async () =>
  within(await thread()).findByRole('combobox', { name: 'Reply in thread' })
const rowOf = async (text: string, within_ = document.body) =>
  (await within(within_).findByText(text)).closest('li') as HTMLElement
const type = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value, selectionStart: value.length } })
const enter = (field: HTMLElement) => fireEvent.keyDown(field, { key: 'Enter' })

const about = (patch: Partial<About> = {}): About => ({
  id: uuid(1),
  rootId: null,
  seq: 1,
  author: 'Sam Other',
  text: 'the original',
  deleted: false,
  ...patch,
})

describe('asking Echo about a message', () => {
  it('R1 the button beside Add reaction opens the thread with @Echo and the message named', async () => {
    const { user, sent } = show({
      items: [message(1, { body: 'ship on Friday' })],
      routes: sendRoute,
    })
    const list = await messages()
    const button = within(list).getByRole('button', ASK)
    expect(within(list).getByRole('button', { name: 'Add reaction' }).nextElementSibling).toBe(
      button
    )
    await user.click(button)
    const field = (await replyBox()) as HTMLTextAreaElement
    await waitFor(() => expect(field).toHaveValue('@Echo '))
    await waitFor(() => expect(field).toHaveFocus())
    expect(field.selectionStart).toBe(6)
    expect(within(await thread()).getByText('Asking about Sam Other: ship on Friday')).toBeVisible()
    type(field, '@Echo why?')
    enter(field)
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1])).toMatchObject({
      body: '<@echo> why?',
      rootId: uuid(1),
      aboutId: uuid(1),
    })
    await waitFor(() => expect(screen.queryByRole('button', STOP)).not.toBeInTheDocument())
  })

  it('R1 inside a thread it keeps the draft, mentions Echo once, and another replaces it', async () => {
    const { user } = show({
      route: open,
      items: [rootWith(1)],
      replies: [reply(1, { body: 'a reply' })],
    })
    const field = await replyBox()
    type(field, 'and why')
    const panel = await thread()
    await user.click(within(await rowOf('a reply', panel)).getByRole('button', ASK))
    await waitFor(() => expect(field).toHaveValue('@Echo and why'))
    expect(within(panel).getByText('Asking about Sam Other: a reply')).toBeVisible()
    await user.click(within(await rowOf('the original', panel)).getByRole('button', ASK))
    expect(await within(panel).findByText('Asking about Sam Other: the original')).toBeVisible()
    expect(within(panel).queryByText('Asking about Sam Other: a reply')).not.toBeInTheDocument()
    expect(field).toHaveValue('@Echo and why')
    expect(screen.getByTestId('location')).toHaveTextContent(`thread=${uuid(1)}`)
  })

  it('R1 the reference stays with the thread, and can be taken off', async () => {
    const { user, sent } = show({ items: [rootWith(0)], routes: sendRoute })
    await user.click(within(await messages()).getByRole('button', ASK))
    await within(await thread()).findByRole('button', STOP)
    await user.click(screen.getByRole('button', { name: 'Back to the conversation' }))
    await user.click(within(await messages()).getByRole('button', { name: 'Reply in thread' }))
    const panel = await thread()
    expect(await replyBox()).toHaveValue('@Echo ')
    await user.click(within(panel).getByRole('button', STOP))
    await waitFor(() => expect(within(panel).queryByRole('button', STOP)).not.toBeInTheDocument())
    enter(await replyBox())
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1])).not.toHaveProperty('aboutId')
  })

  it('R1 a message that no longer mentions Echo names nothing', async () => {
    const { user, sent } = show({ items: [rootWith(0)], routes: sendRoute })
    await user.click(within(await messages()).getByRole('button', ASK))
    const field = await replyBox()
    await waitFor(() => expect(field).toHaveValue('@Echo '))
    type(field, 'never mind')
    enter(field)
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1])).not.toHaveProperty('aboutId')
    await waitFor(() => expect(screen.queryByRole('button', STOP)).not.toBeInTheDocument())
  })

  it('R1 a refused one says why on the unsent message, and Retry names it again', async () => {
    const reason = 'That message is not in this thread.'
    const { user, sent } = show({
      items: [rootWith(0)],
      routes: {
        [`POST ${BASE}/messages`]: () => errorResponse(409, reason, 'about_not_in_thread'),
      },
    })
    await user.click(within(await messages()).getByRole('button', ASK))
    const field = await replyBox()
    await waitFor(() => expect(field).toHaveValue('@Echo '))
    enter(field)
    const panel = await thread()
    expect(await within(panel).findByText(reason)).toBeVisible()
    expect(within(panel).getByText('Asking about Sam Other: the original')).toBeVisible()
    await user.click(within(panel).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(2))
    expect(body(sent('POST', `${BASE}/messages`)[1]?.[1]).aboutId).toBe(uuid(1))
  })

  it('R1 a sent question links to the reply or shows the original it was about', async () => {
    const question = (n: number, asked: About) => reply(n, { body: `question ${n}`, about: asked })
    const { user } = show({
      route: open,
      items: [rootWith(5)],
      replies: [
        reply(1),
        question(2, about({ id: uuid(501), rootId: uuid(1), seq: 1, text: 'reply 1' })),
        question(3, about()),
        question(4, about({ deleted: true, text: '' })),
        question(5, about({ text: '' })),
      ],
    })
    const panel = await thread()
    const link = await within(panel).findByRole('link', { name: 'Asking about Sam Other: reply 1' })
    expect(link).toHaveAttribute('href', `/channels/${CHANNEL}?thread=${uuid(1)}&message=1`)
    expect(
      within(panel).getByText('Asking about a deleted message').closest('a, button')
    ).toBeNull()
    expect(
      within(panel).getByRole('button', { name: 'Asking about Sam Other’s files' })
    ).toBeVisible()
    const scroll = within(panel).getByTestId('message-scroll')
    scroll.scrollTop = 200
    await user.click(
      within(panel).getByRole('button', { name: 'Asking about Sam Other: the original' })
    )
    expect(scroll.scrollTop).toBe(0)
    expect(within(panel).getByText('the original').closest('li')).toHaveFocus()
  })

  it('R1 is offered in a direct message, never on a deleted or unfinished message', async () => {
    show({
      route: open,
      props: { kind: 'dm', name: null, people: [{ ...SAM }] },
      items: [rootWith(2)],
      replies: [
        reply(1, { deletedAt: new Date(), body: '' }),
        reply(2, { author: null, body: '', echo: { state: 'thinking', sources: [] } }),
      ],
    })
    const panel = await thread()
    await within(panel).findByText('Message deleted')
    expect(within(panel).getAllByRole('button', ASK)).toHaveLength(1)
    expect(within(await messages()).getByRole('button', ASK)).toBeInTheDocument()
  })

  it.each([
    ['where Ask Echo is off', { session: { domains: ['messaging'] } }],
    ['to someone who has not joined', { props: { isMember: false } }],
    ['in the conversation with Echo', { props: { withEcho: true, kind: 'dm', name: null } }],
  ] as const)('R1 is not offered %s', async (_, options) => {
    show({ items: [mine(1)], ...(options as Parameters<typeof show>[0]) })
    await within(await messages()).findByText('message 1')
    expect(screen.queryByRole('button', ASK)).not.toBeInTheDocument()
  })
})

describe("Echo's face under an original", () => {
  const people = [1, 2, 3].map(n => ({ id: uuid(900_020 + n), name: `P${n}`, avatarUrl: null }))
  const faces = async (repliers: typeof people, echoAt?: number) => {
    const root = rootWith(4)
    show({
      items: [{ ...root, thread: root.thread && { ...root.thread, repliers, echoAt } }],
    })
    const row = await screen.findByRole('button', { name: /4 replies/ })
    return [...(row.querySelector('[aria-hidden="true"]')?.children ?? [])].map(face =>
      face.hasAttribute('data-echo-avatar') ? 'echo' : 'person'
    )
  }

  it('R2 is drawn at its place among the repliers, three faces at most', async () => {
    expect(await faces(people, 1)).toEqual(['person', 'echo', 'person'])
  })

  it('R2 is drawn alone when only Echo replied', async () => {
    expect(await faces([], 0)).toEqual(['echo'])
  })

  it('R2 is not drawn when it is not among the last to reply', async () => {
    expect(await faces(people.slice(0, 2))).toEqual(['person', 'person'])
  })
})
