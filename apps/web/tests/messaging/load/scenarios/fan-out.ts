import { performance } from 'node:perf_hooks'
import type { ChannelListResponse } from '@rocketflare/shared/channels/index'
import type { SentMessage } from '@rocketflare/shared/messages/index'
import { type Ask, asksOf, type Tab } from '../client'
import { pool, quantile, type Scenario } from '../world'

/** Requests in flight at once: what a few hundred tabs reach the database with. */
const WIDTH = 50

export default {
  id: 'fan-out',
  title: 'What one message sets off',
  about:
    'One person posts in the busy channel. Every member with Echo open is told, and their tabs ask the server for what they need. This counts those requests and runs them all.',
  async run(world) {
    const { size, members, busyId } = world
    const online = members.slice(0, size.online)
    const [author] = online as [string, ...string[]]
    const elsewhere = new Map<string, string>()
    await pool(
      online.slice(size.viewing).map(userId => async () => {
        const list = await world.call<ChannelListResponse>(userId, 'GET', '/channels')
        elsewhere.set(userId, list.body.items.find(c => c.id !== busyId)?.id ?? busyId)
      }),
      WIDTH
    )
    const tabs: Tab[] = online.map(userId => ({
      userId,
      channelId: elsewhere.get(userId) ?? busyId,
    }))
    world.nudges()

    const { body: sent } = await world.call<SentMessage>(
      author,
      'POST',
      `/channels/${busyId}/messages`,
      { clientId: crypto.randomUUID(), body: 'One message to everyone' }
    )
    const times: number[] = []
    const ask = (asks: Ask[]) =>
      pool(
        asks.map(({ userId, path }) => async () => {
          times.push((await world.call(userId, 'GET', path)).ms)
        }),
        WIDTH
      )
    const started = performance.now()
    const told = world.nudges()
    await ask(tabs.flatMap(tab => asksOf(tab, told, sent.rev - 1)))
    const readers = tabs.filter(tab => tab.channelId === busyId && tab.userId !== author)
    await pool(
      readers.map(({ userId }) => async () => {
        times.push(
          (await world.call(userId, 'POST', `/channels/${busyId}/read`, { seq: sent.seq })).ms
        )
      }),
      WIDTH
    )
    const read = world.nudges()
    await ask(tabs.flatMap(tab => asksOf(tab, read, sent.rev)))
    return [
      {
        key: 'fan-out.requests',
        label: 'Requests per message',
        unit: '',
        value: times.length,
        better: 'lower',
      },
      {
        key: 'fan-out.hub-calls',
        label: 'Calls to the live connection hub per message',
        unit: '',
        // Cloudflare bills each call, and nothing for what the hub then sends to the tabs.
        value: told.length + read.length,
        better: 'lower',
      },
      {
        key: 'fan-out.settled',
        label: 'Until every tab is up to date',
        unit: 'ms',
        value: performance.now() - started,
        better: 'lower',
      },
      {
        key: 'fan-out.p95',
        label: 'Slowest of those requests (p95)',
        unit: 'ms',
        value: quantile(times, 0.95),
        better: 'lower',
      },
    ]
  },
} satisfies Scenario
