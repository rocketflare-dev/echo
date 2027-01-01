// @vitest-isolate
// Reads what is logged, and a logger already made by another file would write past it.
/** Nothing of a question, of an answer or of what Gantry refused is in a log line, or kept beside the call. */
import { allTables } from '@rocketflare/kit-sdk/db'
import { createTestEnv, setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import { eq } from 'drizzle-orm'
import { afterEach, expect, it, vi } from 'vitest'
import { conversation } from '../../messaging/api/conversation'
import { connectGantry, gantryStandIn, Refusal, STOP, stop, TASK, task } from './stand-in'

const db = setupTestDatabase()
const { workspace, call } = conversation(db)
const gantry = gantryStandIn()
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('logs and records a call without its words', async () => {
  gantry.reset()
  vi.stubGlobal('fetch', gantry.vendor.fetch)
  const { ann, tenantId } = await workspace()
  await connectGantry(db, tenantId, ann, 'tok-ann')
  const lines: string[] = []
  for (const stream of [process.stdout, process.stderr])
    vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => {
      lines.push(String(chunk))
      return true
    })
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, level).mockImplementation((...said: unknown[]) => {
      lines.push(JSON.stringify(said))
    })
  const env = createTestEnv({
    LOG_LEVEL: 'debug',
    FEATURES_ENABLED: 'integrations',
    OAUTH_ENCRYPTION_KEY: 'testkit-integrations-key-0123456789-abcdefghijklmnopqrstuvwxyz',
  } as never)
  gantry.now.answers.gantry_get_task = task({ stop: stop({ detail: 'asked-quietly' }) })
  await call(ann, 'POST', '/api/gantry/links', { urls: [TASK] }, env)
  const answer = {
    url: TASK,
    stopId: STOP,
    answer: { decision: 'changes', note: 'said-quietly' },
  }
  await call(ann, 'POST', '/api/gantry/answer', answer, env)
  gantry.now.answers.gantry_answer = new Refusal('bad_arguments', 'refused-quietly')
  await call(ann, 'POST', '/api/gantry/answer', answer, env)

  const logged = lines.join('')
  expect(logged).toContain('/api/gantry/answer')
  const { auditEvents } = allTables(db)
  const rows = await db.select().from(auditEvents).where(eq(auditEvents.tenantId, tenantId))
  expect(rows.length).toBeGreaterThanOrEqual(3)
  for (const held of [logged, JSON.stringify(rows)]) {
    expect(held).not.toContain('quietly')
    expect(held).not.toContain('tok-ann')
  }
})
