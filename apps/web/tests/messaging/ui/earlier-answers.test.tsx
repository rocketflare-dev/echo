/** An earlier answer Echo gave: a reply of its own, which the person who asked judges. */
import { errorResponse } from '@rocketflare/kit-testkit/integration'
import type { Message } from '@rocketflare/shared/messages/index'
import { screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API, body, CHANNEL, reply, rootWith, show, uuid } from './harness'

afterEach(() => vi.unstubAllGlobals())

const URL_ = `${API}/earlier-answers/${uuid(1)}`
const TEXT = 'This was answered before. Sam said on 3 Nov 2026:\n> 30 days from the invoice date'

const open = (
  mayJudge: boolean,
  answer: () => Response = () => new Response(null, { status: 204 })
) => {
  const answered: Message = reply(2, {
    author: null,
    body: TEXT,
    echo: { state: 'answered', sources: [], ...(mayJudge && { mayJudge }) },
  })
  return show({
    route: `/channels/${CHANNEL}?thread=${uuid(1)}`,
    items: [rootWith(1)],
    replies: [answered],
    routes: { [`PUT ${URL_}`]: answer },
  })
}

describe('an earlier answer', () => {
  it('R4: is read as a reply with the words quoted, and only its asker is asked about it', async () => {
    open(false)
    const words = await screen.findByText('30 days from the invoice date')
    expect(words.closest('blockquote')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Helpful' })).toBeNull()
  })

  it.each([
    ['Helpful', 'helped'],
    ['Not helpful', 'not_helpful'],
  ])('R4: %s is said once, and the buttons go', async (name, verdict) => {
    const { sent, user } = open(true)
    await user.click(await screen.findByRole('button', { name }))
    await waitFor(() => expect(screen.queryByRole('button', { name })).toBeNull())
    expect(sent('PUT', URL_)).toHaveLength(1)
    expect(body(sent('PUT', URL_)[0]?.[1])).toEqual({ verdict })
  })

  it('R5: one that fails can be said again', async () => {
    const { sent, user } = open(true, () => errorResponse(500, 'broke'))
    const button = await screen.findByRole('button', { name: 'Not helpful' })
    await user.click(button)
    await waitFor(() => expect(sent('PUT', URL_)).toHaveLength(1))
    await waitFor(() => expect(button).toBeEnabled())
  })
})
