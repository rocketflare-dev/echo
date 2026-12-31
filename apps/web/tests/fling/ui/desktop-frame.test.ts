/** Kit edit: the desktop app keeps a frame of another site in its window (`holdFrame`). */
import { SHELL_ANSWER_EVENT, SHELL_KEY } from '@rocketflare/plugin-desktop/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { desktopPage } from '@/plugins/desktop/ui'

const { holdFrame } = await desktopPage.load()

type Sent = { id: string; call: string; args: unknown }
const said: Sent[] = []

/** The desktop app around the page, which answers every call the same way. */
function inApp(result: object | null) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Test RocketflareShell/1')
  Object.assign(window, {
    [SHELL_KEY]: {
      kind: 'desktop',
      post: (text: string) => {
        const request = JSON.parse(text) as Sent
        said.push(request)
        if (!result) return
        const detail = JSON.stringify({ v: 1, id: request.id, result })
        queueMicrotask(() => window.dispatchEvent(new CustomEvent(SHELL_ANSWER_EVENT, { detail })))
      },
    },
  })
}

afterEach(() => {
  delete (window as unknown as Record<string, unknown>)[SHELL_KEY]
  said.length = 0
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('a frame of another site in the desktop app', () => {
  it('R8. asks the app first, and says when the frame has gone', async () => {
    inApp({ ok: true })
    const end = await holdFrame()
    end?.()
    expect(said.map(({ call, args }) => [call, args])).toEqual([
      ['frame', { on: true }],
      ['frame', { on: false }],
    ])
  })

  it('is not drawn where the app is too old to keep it', async () => {
    inApp({ ok: false, why: 'unavailable' })
    expect(await holdFrame()).toBeNull()
  })

  it('is not drawn where the app says nothing', async () => {
    vi.useFakeTimers()
    inApp(null)
    const held = holdFrame()
    await vi.advanceTimersByTimeAsync(3000)
    expect(await held).toBeNull()
  })

  it('needs nobody’s leave in a browser', async () => {
    expect(await holdFrame()).toBeTypeOf('function')
    expect(said).toEqual([])
  })
})
