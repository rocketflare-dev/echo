/** `POST /api/batch`: each read answers as it does alone, for the same person, and the session is read once. */
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { request, setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import { BATCH_MAX, batchAnswerSchema } from '@rocketflare/shared/batch/index'
import { eq } from 'drizzle-orm'
import { PostgresJsPreparedQuery } from 'drizzle-orm/postgres-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const { person, workspace, call } = conversation(db)
afterEach(() => vi.restoreAllMocks())

const OPENING = [
  '/api/messaging/channels',
  '/api/messaging/home',
  '/api/messaging/blocks',
  '/api/messaging/presence',
  '/api/messaging/mentions/unread',
  '/api/notifications?unreadOnly=true&pageSize=5',
  '/api/invitations/pending',
  '/api/agents/interrupts?status=pending&mine=true&pageSize=1',
]

async function batch(who: Pick<Person, 'headers'> | null, paths: string[]) {
  const res = await request(
    '/api/batch',
    { method: 'POST', headers: who?.headers ?? {} },
    { json: { paths } }
  )
  expect(res.status).toBe(200)
  expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8')
  const lines = (await res.text()).trim().split('\n')
  const answers = lines.map(line => batchAnswerSchema.parse(JSON.parse(line)))
  expect(answers.map(one => one.i).sort((a, b) => a - b)).toEqual(paths.map((_, i) => i))
  return answers.sort((a, b) => a.i - b.i)
}

describe('POST /api/batch', () => {
  it('answers what each route answers alone', async () => {
    const { ann } = await workspace()
    const together = await batch(ann, OPENING)
    for (const [i, path] of OPENING.entries()) {
      const alone = await call(ann, 'GET', path)
      expect([path, together[i]?.status]).toEqual([path, alone.status])
      expect(JSON.parse(together[i]?.body ?? '')).toEqual(await alone.json())
    }
  })

  it('reads the session once', async () => {
    const { ann } = await workspace()
    const sessions: string[] = []
    const execute = PostgresJsPreparedQuery.prototype.execute
    vi.spyOn(PostgresJsPreparedQuery.prototype, 'execute').mockImplementation(function (
      this: InstanceType<typeof PostgresJsPreparedQuery>,
      values
    ) {
      const { queryString } = this as unknown as { queryString: string }
      if (/FROM user_sessions us/.test(queryString)) sessions.push(queryString)
      return execute.call(this, values)
    })
    await batch(ann, OPENING)
    expect(sessions).toHaveLength(1)
  })

  it('shows nobody a channel they could not open alone', async () => {
    const [ours, theirs] = [await workspace(), await workspace()]
    const made = await call(theirs.ann, 'POST', '/api/messaging/channels', {
      name: 'theirs',
      kind: 'public',
    })
    const { id } = (await made.json()) as { id: string }
    const paths = ['', '/messages', '/members'].map(at => `/api/messaging/channels/${id}${at}`)
    for (const one of await batch(theirs.ann, paths)) expect(one.status).toBe(200)
    for (const one of await batch(ours.ann, paths)) expect(one.status).toBe(404)
  })

  it('refuses each read to nobody, to one removed, to one blocked and to a visiting admin', async () => {
    const { tenantId, ann } = await workspace()
    const paths = ['/api/messaging/blocks', '/api/messaging/home']
    const statuses = async (who: Person | null) => (await batch(who, paths)).map(a => a.status)
    expect(await statuses(null)).toEqual([401, 401])
    expect(await statuses(await person(tenantId, 'support', true))).toEqual([403, 403])
    expect(await statuses(ann)).toEqual([200, 200])
    await db.update(users).set({ blockedAt: new Date() }).where(eq(users.id, ann.id))
    expect(await statuses(ann)).toEqual([403, 403])
    await db.update(users).set({ blockedAt: null }).where(eq(users.id, ann.id))
    await db.delete(tenantUsers).where(eq(tenantUsers.userId, ann.id))
    expect(await statuses(ann)).toEqual([403, 403])
  })

  it('keeps a guest to the paths they have', async () => {
    const { tenantId } = await workspace()
    const guest = await person(tenantId, 'guest' as 'member')
    const [channels, groups] = await batch(guest, ['/api/messaging/channels', '/api/groups'])
    expect(channels?.status).toBe(200)
    expect(groups?.status).toBe(403)
  })

  it.each([
    ['a path that is not listed', ['/api/admin/users']],
    ['another host', ['//evil.example/api/messaging/blocks']],
    ['a way out of a listed path', ['/api/messaging/blocks/../../admin/users']],
    ['itself', ['/api/batch']],
    ['none', []],
    ['too many', Array(BATCH_MAX + 1).fill('/api/messaging/blocks')],
  ])('refuses %s', async (_, paths) => {
    const { ann } = await workspace()
    const res = await call(ann, 'POST', '/api/batch', { paths })
    expect(res.status).toBe(400)
  })
})
