// @vitest-isolate
// Reads what is logged, and a logger already made by another file would write past it.
/** A fling's name is in the path of two routes, and in no log line (a kit edit to `requestLogPath`). */
import {
  createTestEnv,
  createTestSession,
  createTestTenant,
  createTestUser,
  linkUserToTenant,
  request,
  sessionCookieHeader,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { afterEach, expect, it, vi } from 'vitest'

const db = setupTestDatabase()
afterEach(() => {
  vi.restoreAllMocks()
})

it('keeps a fling’s name out of the request’s log line', async () => {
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
  const tenant = await createTestTenant(db)
  const user = await createTestUser(db)
  await linkUserToTenant(db, user.id, tenant.id, 'member')
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenant.id))
  const env = createTestEnv({ LOG_LEVEL: 'debug' } as never)
  for (const path of ['sites/quarterlyplan', 'sites/quarterlyplan/updates'])
    await request(`/api/fling/${path}`, { headers }, { env })
  expect(lines.join('')).toContain('/api/fling/sites/[redacted]')
  expect(lines.join('')).not.toContain('quarterlyplan')
})
