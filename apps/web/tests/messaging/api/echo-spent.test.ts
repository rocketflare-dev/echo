/** What an answer cost, under the answer: for everyone who may read it but a guest. */
import { allTables } from '@rocketflare/kit-sdk/db'
import { createTestEnv, setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import type { Message } from '@rocketflare/shared/messages/index'
import { eq } from 'drizzle-orm'
import { expect, it } from 'vitest'
import { messagingMessages } from '@/messaging/db/schema'
import { conversation } from './conversation'
import { echoRuns } from './echo-runs'

const db = setupTestDatabase()
const { workspace, channel, send, thread } = conversation(db)
const { answer, runsOf } = echoRuns(db)

it('is the run’s whole spend, and says nothing until the run has ended', async () => {
  const w = await workspace()
  const general = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
  const env = createTestEnv()
  const question = await send(w.ann, general, '<@echo> when does it fly?', undefined, env)
  const replyFor = async (who: typeof w.ann): Promise<Message | undefined> =>
    (await thread(who, general, question.id)).items.find((one: Message) => one.echo)
  expect((await replyFor(w.ann))?.echo?.spent).toBeUndefined()

  await answer(env, w.tenantId)
  const [run] = await runsOf(w.tenantId)
  const { aiUsage } = allTables(db)
  const calls = await db
    .select()
    .from(aiUsage)
    .where(eq(aiUsage.agentRunId, run?.id ?? ''))
  expect(calls.length).toBeGreaterThan(0)
  const tokens = calls.reduce(
    (all, one) =>
      all + one.inputTokens + one.outputTokens + one.cacheReadTokens + one.cacheWriteTokens,
    0
  )
  const priced = calls.flatMap(one => one.costMicrocents ?? [])
  const costMicrocents = priced.length ? priced.reduce((a, b) => a + b, 0) : null
  for (const who of [w.ann, w.ben])
    expect((await replyFor(who))?.echo).toMatchObject({
      state: 'answered',
      spent: { tokens, costMicrocents },
    })

  // Private to Ann: Ben is told nothing of it, its cost included.
  const reply = await replyFor(w.ann)
  await db
    .update(messagingMessages)
    .set({ privateToUserId: w.ann.id })
    .where(eq(messagingMessages.id, reply?.id ?? ''))
  expect((await replyFor(w.ben))?.echo?.spent).toBeUndefined()
  expect((await replyFor(w.ann))?.echo?.spent).toEqual({ tokens, costMicrocents })
})
