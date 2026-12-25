import { performance } from 'node:perf_hooks'
import { pool, quantile, type Scenario } from '../world'

const ALONE = 25
const AT_ONCE = 60
const WIDTH = 10

export default {
  id: 'send',
  title: 'Sending into a busy channel',
  about:
    'Messages in one channel are saved one after another, so the time each send holds the channel sets how many it can take a second. Edits, reactions and joins wait in the same line.',
  async run(world) {
    const { members, busyId } = world
    const send = (i: number) =>
      world.call(members[i % world.size.online] as string, 'POST', `/channels/${busyId}/messages`, {
        clientId: crypto.randomUUID(),
        body: `Message ${i} of a busy minute`,
      })
    const alone: number[] = []
    const statements = await world.statements(async () => {
      for (let i = 0; i < ALONE; i++) alone.push((await send(i)).ms)
    })
    const started = performance.now()
    const together = await pool(
      Array.from({ length: AT_ONCE }, (_, i) => async () => (await send(i)).ms),
      WIDTH
    )
    const each = (performance.now() - started) / AT_ONCE
    return [
      {
        key: 'send.per-second',
        label: 'Sends one channel takes a second',
        unit: '/s',
        value: 1000 / each,
        better: 'higher',
      },
      {
        key: 'send.held',
        label: 'Channel held by each send',
        unit: 'ms',
        value: each,
        better: 'lower',
      },
      {
        key: 'send.p50',
        label: 'One send and telling everyone, nobody else sending (median)',
        unit: 'ms',
        value: quantile(alone, 0.5),
        better: 'lower',
      },
      {
        key: 'send.queued-p95',
        label: `One send, ${WIDTH} people sending (p95)`,
        unit: 'ms',
        value: quantile(together, 0.95),
        better: 'lower',
      },
      {
        key: 'send.statements',
        label: 'Database statements per send',
        unit: '',
        value: statements / ALONE,
        better: 'lower',
      },
    ]
  },
} satisfies Scenario
