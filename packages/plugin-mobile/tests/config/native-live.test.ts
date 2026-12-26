/** The live connection: when it comes back, what it passes on, and what it asks for again. */
import type { RealtimeEvent } from '@rocketflare/kit-contracts/registry/realtime'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRefresher, createSeldom } from '../../src/native/live/refresher'
import {
  createLiveSocket,
  HEARTBEAT_MS,
  type Socket,
  waitBefore,
} from '../../src/native/live/socket'

let made: (Socket & { url: string; sent: string[]; isClosed: boolean })[]
let said: string[]
let events: RealtimeEvent[]
beforeEach(() => {
  vi.useFakeTimers()
  made = []
  said = []
  events = []
})
afterEach(() => vi.useRealTimers())

const start = (random = () => 1) => {
  const live = createLiveSocket({
    origin: 'https://app.example.com',
    open(url) {
      const socket = {
        url,
        sent: [] as string[],
        isClosed: false,
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        send: (text: string) => void socket.sent.push(text),
        close: () => {
          socket.isClosed = true
        },
      }
      made.push(socket)
      return socket
    },
    opened: () => said.push('opened'),
    closed: () => said.push('closed'),
    refused: () => said.push('refused'),
    event: event => events.push(event),
    unknown: () => said.push('unknown'),
    random,
  })
  live.start('acme')
  return live
}
const newest = () => made.at(-1) as (typeof made)[number]
const change = (entity: string) =>
  JSON.stringify({
    type: 'entity.changed',
    tenantId: 'acme',
    at: '2026-01-01T00:00:00.000Z',
    payload: { entity },
  })

it('connects over TLS for one organisation, once', () => {
  start().start('acme')
  expect(made.map(s => s.url)).toEqual(['wss://app.example.com/ws?tenantId=acme'])
})

it('waits longer each time the server is out of reach, and at first again once it was not', () => {
  start()
  for (const wait of [1000, 2000, 4000]) {
    newest().onclose?.({ code: 1006 })
    const before = made.length
    vi.advanceTimersByTime(wait - 1)
    expect(made).toHaveLength(before)
    vi.advanceTimersByTime(1)
    expect(made).toHaveLength(before + 1)
  }
  expect(said).toEqual(['refused', 'refused', 'refused'])
  newest().onopen?.()
  newest().onclose?.({ code: 1006 })
  expect(said.slice(3)).toEqual(['opened', 'closed'])
  vi.advanceTimersByTime(1000)
  expect(made).toHaveLength(5)
  expect(waitBefore(50, () => 1)).toBe(30_000)
})

it('comes back within five seconds after a new version of the server, at a moment of its own', () => {
  start(() => 0.5)
  newest().onopen?.()
  newest().onclose?.({ code: 1012 })
  vi.advanceTimersByTime(2549)
  expect(made).toHaveLength(1)
  vi.advanceTimersByTime(1)
  expect(made).toHaveLength(2)
})

it('notices a connection that went quiet, and makes another', () => {
  start()
  const first = newest()
  first.onopen?.()
  vi.advanceTimersByTime(HEARTBEAT_MS)
  first.onmessage?.({ data: '{"type":"pong"}' })
  vi.advanceTimersByTime(HEARTBEAT_MS)
  expect(first.sent).toHaveLength(2)
  expect(first.isClosed).toBe(false)
  vi.advanceTimersByTime(HEARTBEAT_MS)
  expect(first.isClosed).toBe(true)
  vi.advanceTimersByTime(1000)
  expect(made).toHaveLength(2)
})

it('passes on events only, and none once it was stopped', () => {
  const live = start()
  const socket = newest()
  const hear = socket.onmessage
  for (const data of ['{"type":"pong"}', 'not json', '{"type":"unknown"}', change('orders')])
    hear?.({ data })
  expect(events.map(e => e.payload)).toEqual([{ entity: 'orders' }])
  live.stop()
  expect(socket.isClosed).toBe(true)
  expect(socket.onmessage).toBeNull()
  vi.advanceTimersByTime(60_000)
  expect(made).toHaveLength(1)
})

it('says that something changed for an event of a newer server, and not for the answer to a ping', () => {
  start()
  const event = { type: 'poll.closed', tenantId: 'acme', at: '2026-01-01T00:00:00.000Z' }
  newest().onmessage?.({ data: '{"type":"pong"}' })
  expect(said).toEqual([])
  newest().onmessage?.({ data: JSON.stringify(event) })
  expect([said, events]).toEqual([['unknown'], []])
})

it('asks for everything at the first event nobody here knows, and seldom for those that follow', () => {
  const run = vi.fn()
  const seldom = createSeldom(run, 10_000)
  for (let i = 0; i < 20; i++) seldom.ask()
  expect(run).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(10_000)
  expect(run).toHaveBeenCalledTimes(2)
  seldom.ask()
  seldom.stop()
  vi.advanceTimersByTime(60_000)
  expect(run).toHaveBeenCalledTimes(2)
})

it('another organisation gets a connection of its own', () => {
  const live = start()
  live.start('globex')
  expect(made.map(s => [s.url.split('=')[1], s.isClosed])).toEqual([
    ['acme', true],
    ['globex', false],
  ])
})

it('finishes the request under way during a burst of events, then asks once more', async () => {
  const queries = new QueryClient()
  const answers: ((value: number) => void)[] = []
  const ask = vi.fn(() => new Promise<number>(resolve => answers.push(resolve)))
  const stop = new QueryObserver(queries, { queryKey: ['orders', 'list'], queryFn: ask }).subscribe(
    () => {}
  )
  const answer = async (n: number) => {
    answers.shift()?.(n)
    await vi.advanceTimersByTimeAsync(0)
  }
  await answer(1)
  const refresh = createRefresher(queries)
  for (let i = 0; i < 20; i++) void refresh(['orders'])
  expect(ask).toHaveBeenCalledTimes(2)
  await answer(2)
  expect(queries.getQueryData(['orders', 'list'])).toBe(2)
  expect(ask).toHaveBeenCalledTimes(3)
  await answer(3)
  expect(ask).toHaveBeenCalledTimes(3)
  stop()
})
