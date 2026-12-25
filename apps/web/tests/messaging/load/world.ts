/** What every scenario is handed: the seeded workspace, signed-in people, and measured requests. */
import { type ChildProcess, fork } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import {
  createTestEnv,
  createTestSession,
  request,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { PostgresJsPreparedQuery } from 'drizzle-orm/postgres-js/session'
import { type Profile, profile } from './profiles'
import { type Workspace, workspace } from './seed'

export interface Metric {
  /** Never renamed: it joins one run's number to the next's. */
  key: string
  label: string
  unit: string
  value: number
  better: 'lower' | 'higher'
}

/** One file in `scenarios/`, found by itself. */
export interface Scenario {
  id: string
  title: string
  /** What the numbers mean for people using Echo, for the report. */
  about: string
  run(world: World): Promise<Metric[]>
}

export interface Reply<T = unknown> {
  status: number
  ms: number
  body: T
}

export interface Nudge {
  /** `null`: everyone in the workspace. */
  to: string[] | null
  entity: string
  payload: Record<string, unknown>
}

export interface World extends Workspace {
  size: Profile
  db: ReturnType<typeof setupTestDatabase>
  /** One request as this person, over the slow link. A refusal throws. */
  call<T>(userId: string, method: 'GET' | 'POST', path: string, body?: unknown): Promise<Reply<T>>
  /** Nudges sent since the last call. */
  nudges(): Nudge[]
  /** Statements sent while `work` ran. */
  statements(work: () => Promise<unknown>): Promise<number>
  /** Jobs queued since the last call. */
  jobs(): { type: string; delaySeconds: number }[]
}

export const quantile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0
}

/** Run every task, `width` at a time. */
export async function pool<T>(tasks: (() => Promise<T>)[], width: number): Promise<T[]> {
  const results: T[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: width }, async () => {
      while (next < tasks.length) {
        const i = next++
        results[i] = await (tasks[i] as () => Promise<T>)()
      }
    })
  )
  return results
}

export async function openWorld(): Promise<World & { close(): void }> {
  const size = profile()
  const db = setupTestDatabase()
  const place = await workspace(db)

  const direct = new URL(process.env.DATABASE_URL ?? '')
  const link: ChildProcess = fork(fileURLToPath(new URL('./slow-link.mjs', import.meta.url)), [], {
    env: { ...process.env, PG_PORT: direct.port, RTT_MS: String(size.rttMs) },
    execArgv: [],
  })
  const port = await new Promise<number>((resolve, reject) => {
    link.once('message', message => resolve((message as { port: number }).port))
    link.once('error', reject)
    link.once('exit', code => reject(new Error(`slow-link ended: ${code}`)))
  })
  const slow = new URL(direct)
  slow.port = String(port)
  const env = createTestEnv({
    TENANT_SCOPE_MODE: 'enforce',
    HYPERDRIVE: { connectionString: slow.toString() } as unknown as Hyperdrive,
  })

  let sent = 0
  const prepared = PostgresJsPreparedQuery.prototype
  const execute = prepared.execute
  prepared.execute = function (this: typeof prepared, values) {
    sent++
    return execute.call(this, values)
  }

  const sessions = new Map<string, Record<string, string>>()
  const headersOf = async (userId: string) => {
    const held = sessions.get(userId)
    if (held) return held
    const made = sessionCookieHeader(await createTestSession(db, userId, place.tenantId))
    sessions.set(userId, made)
    return made
  }
  // Signed in before anything is timed.
  for (const userId of place.members.slice(0, size.online)) await headersOf(userId)

  let jobsSeen = 0
  const world: World = {
    ...place,
    size,
    db,
    async call<T>(userId: string, method: 'GET' | 'POST', path: string, body?: unknown) {
      const headers = await headersOf(userId)
      const started = performance.now()
      const res = await request(`/api/messaging${path}`, { method, headers }, { env, json: body })
      const text = await res.text()
      const ms = performance.now() - started
      if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${text}`)
      return { status: res.status, ms, body: (text ? JSON.parse(text) : null) as T }
    },
    nudges() {
      const { hub } = stubs(env)
      const found = hub.broadcasts.map(({ args }): Nudge => {
        const event = args.at(-1) as { payload?: Record<string, unknown> }
        const to = args.length > 2 ? [args[1]].flat().map(String) : null
        return { to, entity: String(event.payload?.entity), payload: event.payload ?? {} }
      })
      hub.clear()
      return found
    },
    async statements(work) {
      const before = sent
      await work()
      return sent - before
    },
    jobs() {
      const all = stubs(env).queue.messages
      const fresh = all.slice(jobsSeen)
      jobsSeen = all.length
      return fresh.map(message => {
        const { body, options } = message as {
          body: { type: string }
          options?: { delaySeconds?: number }
        }
        return { type: body.type, delaySeconds: options?.delaySeconds ?? 0 }
      })
    },
  }
  // The app is built at its first request: not part of what is timed.
  await world.call(place.members[0] as string, 'GET', '/channels')
  return {
    ...world,
    close() {
      prepared.execute = execute
      link.removeAllListeners('exit')
      link.kill()
    },
  }
}
