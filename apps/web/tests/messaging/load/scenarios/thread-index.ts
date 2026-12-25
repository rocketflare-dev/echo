import type { SentMessage } from '@rocketflare/shared/messages/index'
import { INDEX_THREAD_JOB } from '@rocketflare/shared/messaging/index'
import type { Scenario } from '../world'

const REPLIES = 10
/** Seconds between two replies of a lively thread. */
const GAP = 3

export default {
  id: 'thread-index',
  title: 'Keeping a lively thread searchable',
  about: `Each time a thread is indexed, all of its text goes to the AI model again. ${REPLIES} replies, one every ${GAP} seconds: how many times is that? Worked out from when the queued jobs would start.`,
  async run(world) {
    const { members, busyId } = world
    const author = members[2] as string
    const post = (rootId?: string) =>
      world.call<SentMessage>(author, 'POST', `/channels/${busyId}/messages`, {
        clientId: crypto.randomUUID(),
        body: 'A thought',
        rootId,
      })
    const root = await post()
    world.jobs()
    const starts: { sent: number; due: number }[] = []
    for (let i = 0; i < REPLIES; i++) {
      await post(root.body.id)
      for (const job of world.jobs())
        if (job.type === INDEX_THREAD_JOB)
          starts.push({ sent: i * GAP, due: i * GAP + job.delaySeconds })
    }
    // A job that starts after another took in its reply finds nothing to do.
    let takenIn = -1
    let runs = 0
    for (const { sent, due } of starts.sort((a, b) => a.due - b.due)) {
      if (sent <= takenIn) continue
      runs++
      takenIn = due
    }
    return [
      {
        key: 'thread-index.runs',
        label: `Times indexed for ${REPLIES} replies`,
        unit: '',
        value: runs,
        better: 'lower',
      },
    ]
  },
} satisfies Scenario
