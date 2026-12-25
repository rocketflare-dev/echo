import type { MessagePage } from '@rocketflare/shared/messages/index'
import { type Metric, quantile, type Scenario } from '../world'

const TIMES = 25

export default {
  id: 'reads',
  title: 'Opening things',
  about:
    'The requests behind the screens people look at most, one at a time, in a workspace with a million messages.',
  async run(world) {
    const { members, busyId } = world
    const reader = members[1] as string
    const newest = await world.call<MessagePage>(reader, 'GET', `/channels/${busyId}/messages`)
    const paths: [string, string, string][] = [
      ['list', 'Channel list', '/channels'],
      ['channel', 'One channel’s details', `/channels/${busyId}`],
      ['page', 'Newest page of messages', `/channels/${busyId}/messages`],
      ['changes', 'What changed', `/channels/${busyId}/changes?since=${newest.body.rev - 1}`],
    ]
    const metrics: Metric[] = []
    for (const [key, label, path] of paths) {
      const times: number[] = []
      for (let i = 0; i < TIMES; i++) times.push((await world.call(reader, 'GET', path)).ms)
      metrics.push({
        key: `reads.${key}`,
        label: `${label} (median)`,
        unit: 'ms',
        value: quantile(times, 0.5),
        better: 'lower',
      })
    }
    return metrics
  },
} satisfies Scenario
