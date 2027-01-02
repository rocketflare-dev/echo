/**
 * Pins the app's edit to kit-platform-cloudflare's `NotificationsHub`: a page that was still loading when its
 * socket opened asks what it missed (`catch_up`) and is told, or told that nobody can say. What the page does
 * with the answer is `apps/web/tests/ui/socket-catch-up.test.tsx`.
 */
import type { RealtimeEvent } from '@rocketflare/shared/realtime'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { NotificationsHub } from '@/worker'

const event: RealtimeEvent = {
  type: 'member.changed',
  tenantId: 't1',
  at: '2026-09-01T00:00:00.000Z',
}

beforeAll(() => vi.stubGlobal('WebSocketRequestResponsePair', class {}))
afterAll(() => vi.unstubAllGlobals())

const socket = (attachment: object) => ({
  send: vi.fn<(data: string) => void>(),
  deserializeAttachment: () => attachment,
})

function hub(stored: Map<string, unknown>) {
  const ctx = {
    blockConcurrencyWhile: (work: () => Promise<unknown>) => work(),
    storage: {
      get: async (key: string) => stored.get(key),
      put: vi.fn(async (key: string, value: unknown) => void stored.set(key, value)),
    },
    setWebSocketAutoResponse: () => {},
    getWebSockets: () => [],
  }
  return { ctx, instance: new NotificationsHub(ctx as unknown as DurableObjectState, {} as never) }
}

describe('the hub tells a page what it missed', () => {
  afterEach(() => vi.useRealTimers())
  const START = new Date('2026-09-01T00:10:00.000Z').getTime()
  const named = (id: string): RealtimeEvent => ({ ...event, payload: { id } })
  const ids = (missed: RealtimeEvent[] | null) =>
    missed?.map(e => (e.payload as { id: string }).id) ?? null

  /** A hub that began a minute and a half ago over `stored`, and what it answers `userId`. */
  async function running(stored = new Map<string, unknown>([['sentUntil', 1]])) {
    vi.useFakeTimers({ now: START })
    const { instance, ctx } = hub(stored)
    await vi.advanceTimersByTimeAsync(90_000)
    const ask = async (userId: string, ageMs: unknown, extra: object = {}) => {
      const ws = socket({ userId, ...extra })
      await instance.webSocketMessage(
        ws as unknown as WebSocket,
        JSON.stringify({ type: 'catch_up', ageMs })
      )
      const frame = JSON.parse(ws.send.mock.calls[0]?.[0] as string)
      expect(frame.type).toBe('caught_up')
      return ids(frame.missed)
    }
    return { instance, ctx, ask }
  }

  it('answers what was sent to that person since, and nothing sent to somebody else by name', async () => {
    const { instance, ask } = await running()
    await instance.broadcast(named('before'))
    await vi.advanceTimersByTimeAsync(20_000)
    await instance.broadcast(named('all'))
    await instance.broadcastToUser('u1', named('one'))
    await instance.broadcastToUsers(['u2', 'u3'], named('two'))
    expect(await ask('u1', 3000)).toEqual(['all', 'one'])
    expect(await ask('u2', 3000)).toEqual(['all', 'two'])
    expect(await ask('u9', 3000, { namedOnly: true })).toEqual([])
    expect(await ask('u3', 3000, { namedOnly: true })).toEqual(['two'])
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await ask('u1', 3000)).toEqual([])
  })

  it('an object that slept answers that nothing was missed, and one that lost events that it cannot say', async () => {
    const stored = new Map<string, unknown>()
    const first = await running(stored)
    await first.instance.broadcast(named('lost'))
    await first.instance.broadcast(named('lost too'))
    // One at its first beginning, and one for both events.
    expect(first.ctx.storage.put).toHaveBeenCalledTimes(2)

    // Replaced straight after, as by a deploy: what it sent is known only to have been sent.
    const second = hub(stored).instance
    const ask = async (ageMs: number) => {
      const ws = socket({ userId: 'u1' })
      await second.webSocketMessage(
        ws as unknown as WebSocket,
        JSON.stringify({ type: 'catch_up', ageMs })
      )
      return JSON.parse(ws.send.mock.calls[0]?.[0] as string).missed
    }
    await vi.advanceTimersByTimeAsync(1000)
    expect(await ask(2000)).toBeNull()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await ask(2000)).toEqual([])
  })

  it('cannot say past what it remembers, for an age that is none, or before it ever stored a time', async () => {
    const { instance, ask } = await running()
    for (let i = 0; i < 201; i++) await instance.broadcast(named(`e${i}`))
    expect(await ask('u1', 1000)).toBeNull()
    for (const age of [undefined, 'x', -1, null]) expect(await ask('u1', age)).toBeNull()
    vi.useRealTimers()
    const fresh = await running(new Map())
    expect(await fresh.ask('u1', 120_000)).toBeNull()
  })

  it('a hub that never sent anything knows so once it has begun a second time', async () => {
    const stored = new Map<string, unknown>()
    await running(stored)
    const { ask } = await running(stored)
    expect(await ask('u1', 1000)).toEqual([])
    vi.setSystemTime(START + 2000)
    const ws = socket({ userId: 'u1' })
    const again = hub(stored).instance
    await vi.advanceTimersByTimeAsync(0)
    await again.webSocketMessage(ws as unknown as WebSocket, '{"type":"catch_up","ageMs":1000}')
    // Within what it cannot speak for, just after its first beginning.
    expect(JSON.parse(ws.send.mock.calls[0]?.[0] as string).missed).toBeNull()
  })
})
