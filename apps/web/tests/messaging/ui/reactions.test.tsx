import { errorResponse } from '@rocketflare/kit-testkit/integration'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BASE, body, message, SAM, show, uuid } from './harness'

const URL = `${BASE}/messages/${uuid(1)}/reactions`
const reacted = (mine: boolean, count: number, names = ['Sam Other']) => ({
  emoji: '👍',
  count,
  mine,
  names,
})
const chip = () => screen.findByRole('button', { name: /^👍/ })

afterEach(() => vi.unstubAllGlobals())

describe('reactions', () => {
  it('R2 a chip shows who, and a click adds mine at once and takes it away again', async () => {
    let on = false
    const { user, sent } = show({
      items: [message(1, { reactions: [reacted(false, 5)] })],
      routes: {
        [`PUT ${URL}`]: (init: RequestInit | undefined) => {
          on = JSON.parse(String(init?.body)).on
          return message(1, { rev: on ? 2 : 3, reactions: [reacted(on, on ? 6 : 5)] })
        },
      },
    })
    const button = await chip()
    expect(button).toHaveAccessibleName('👍 5: Sam Other and 4 others')
    expect(button).toHaveAttribute('aria-pressed', 'false')
    await user.click(button)
    expect(await chip()).toHaveAttribute('aria-pressed', 'true')
    expect(await chip()).toHaveTextContent('6')
    await user.click(await chip())
    await waitFor(async () => expect(await chip()).toHaveTextContent('5'))
    expect(sent('PUT', URL).map(([, init]) => body(init))).toEqual([
      { emoji: '👍', on: true },
      { emoji: '👍', on: false },
    ])
  })

  it('R2 a refused reaction is put back', async () => {
    let refuse: () => void = () => {}
    const held = new Promise<void>(resolve => {
      refuse = resolve
    })
    show({ items: [message(1, { reactions: [reacted(false, 1)] })] })
    const inner = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | globalThis.URL, init?: RequestInit) => {
      if (init?.method !== 'PUT') return inner(input, init)
      await held
      return errorResponse(409, 'Too many', 'too_many_reactions')
    })
    fireEvent.click(await chip())
    await waitFor(async () => expect(await chip()).toHaveTextContent('2'))
    refuse()
    await waitFor(async () => expect(await chip()).toHaveTextContent('1'))
    expect(await chip()).toHaveAttribute('aria-pressed', 'false')
  })

  it('R2 the dialog lists everyone who reacted', async () => {
    const { user } = show({
      items: [message(1, { reactions: [reacted(false, 1)] })],
      routes: { [`GET ${URL}`]: { items: [{ emoji: '👍', people: [SAM] }] } },
    })
    await user.click(await screen.findByRole('button', { name: 'See who reacted' }))
    const list = await screen.findByRole('list', { name: 'Reacted 👍', hidden: true })
    expect(within(list).getByText('Sam Other')).toBeInTheDocument()
  })

  it('R2 adding one: search by name, or type any single emoji', async () => {
    const { user, sent } = show({
      items: [message(1)],
      routes: { [`PUT ${URL}`]: message(1, { rev: 2 }) },
    })
    const add = () => user.click(screen.getByRole('button', { name: 'Add reaction' }))
    await screen.findByText('message 1')
    await add()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search emoji', hidden: true }), {
      target: { value: 'rocket' },
    })
    await user.click(await screen.findByRole('button', { name: /^rocket/, hidden: true }))
    await waitFor(() => expect(sent('PUT', URL)).toHaveLength(1))
    expect(body(sent('PUT', URL)[0]?.[1])).toEqual({ emoji: '🚀', on: true })

    await add()
    const field = screen.getByRole('textbox', { name: 'Any emoji', hidden: true })
    fireEvent.change(field, { target: { value: 'ab' } })
    fireEvent.submit(field.closest('form') as HTMLFormElement)
    expect(screen.getByText('Use one emoji')).toBeInTheDocument()
    fireEvent.change(field, { target: { value: '🦩' } })
    fireEvent.submit(field.closest('form') as HTMLFormElement)
    await waitFor(() => expect(sent('PUT', URL)).toHaveLength(2))
    expect(body(sent('PUT', URL)[1]?.[1])).toEqual({ emoji: '🦩', on: true })
  })

  it('R2 someone who has not joined sees reactions and cannot toggle', async () => {
    const { user, sent } = show({
      items: [message(1, { reactions: [reacted(false, 1)] })],
      props: { isMember: false },
    })
    const button = await chip()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    await user.click(button)
    expect(sent('PUT', URL)).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Add reaction' })).not.toBeInTheDocument()
  })

  it('R14 a deleted message shows no reactions and offers none', async () => {
    const { nudge } = show({ items: [message(1, { reactions: [reacted(false, 1)] })] })
    await chip()
    await nudge(
      message(1, { rev: 9, body: '', deletedAt: new Date(), reactions: [reacted(false, 1)] })
    )
    expect(await screen.findByText('Message deleted')).toBeVisible()
    expect(screen.queryByRole('button', { name: /^👍/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add reaction' })).not.toBeInTheDocument()
  })
})
