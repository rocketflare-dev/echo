import { act, fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { CHANNEL, reply, rootWith, show, thread } from './harness'

const KEY = 'echo.threadWidth'
const root = rootWith(1)
const open = async () => {
  const view = show({
    route: `/channels/${CHANNEL}?thread=${root.id}`,
    items: [root],
    replies: [reply(1)],
  })
  const panel = await thread()
  // Once loaded, the reply box takes the focus.
  await within(panel).findByText('reply 1')
  const edge = screen.getByRole('separator', { name: 'Resize the thread' })
  const width = () => Number(edge.getAttribute('aria-valuenow'))
  const drawn = () => panel.style.getPropertyValue('--thread-width')
  return { ...view, edge, width, drawn }
}

describe('resizing the thread', () => {
  beforeEach(() => localStorage.removeItem(KEY))

  it('R14 the keyboard moves the edge within its limits, and a double click puts it back', async () => {
    const { edge, width, drawn, user } = await open()
    expect(width()).toBe(384)
    act(() => edge.focus())
    await user.keyboard('{ArrowLeft}')
    expect(width()).toBe(408)
    expect(drawn()).toBe('408px')
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(width()).toBe(360)

    await user.keyboard('{Home}{ArrowRight}')
    expect(width()).toBe(Number(edge.getAttribute('aria-valuemin')))
    expect(width()).toBe(320)
    // The messages keep 380.
    await user.keyboard('{End}{ArrowLeft}')
    expect(width()).toBe(Number(edge.getAttribute('aria-valuemax')))
    expect(width()).toBe(window.innerWidth - 380)

    fireEvent.doubleClick(edge)
    expect(width()).toBe(384)
  })

  it('R14 the width is remembered the next time a thread opens', async () => {
    const first = await open()
    act(() => first.edge.focus())
    await first.user.keyboard('{ArrowLeft}')
    first.unmount()
    const again = await open()
    expect(again.width()).toBe(408)
    expect(again.drawn()).toBe('408px')
  })

  it.each(['wide', '', '-40', '12', 'Infinity', 'NaN'])(
    'R14 a stored width of "%s" is ignored',
    async value => {
      localStorage.setItem(KEY, value)
      expect((await open()).width()).toBe(384)
    }
  )
})
