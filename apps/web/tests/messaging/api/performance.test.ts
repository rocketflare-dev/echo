/**
 * A workspace with a year of messages: a busy channel of 100,000 beside 100 others, 600 public
 * channels of 200 people, and one person in 221 conversations.
 *
 * Judged by the plans of the statements the app really sends: captured where drizzle hands them to
 * the driver, with row-level security on, then run again under `EXPLAIN (ANALYZE, BUFFERS)` on a
 * handle scoped the same way. Rows read must follow the page size, never the channel's. The clock is a second,
 * generous check: the design's one second.
 */

import { performance } from 'node:perf_hooks'
import { rows, tenantDatabase } from '@rocketflare/kit-sdk/db'
import { tenants, tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createTestEnv,
  createTestSession,
  createTestTenant,
  json,
  linkUserToTenant,
  request,
  sessionCookieHeader,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import type {
  BrowseChannelsResponse,
  ChannelListResponse,
} from '@rocketflare/shared/channels/index'
import type { MentionListResponse } from '@rocketflare/shared/mentions/index'
import {
  MESSAGE_CHANGES_MAX,
  MESSAGE_PAGE_DEFAULT,
  type MessageChanges,
  type MessagePage,
} from '@rocketflare/shared/messages/index'
import type { ThreadPage } from '@rocketflare/shared/threads/index'
import { eq, inArray, sql } from 'drizzle-orm'
import { PostgresJsPreparedQuery } from 'drizzle-orm/postgres-js/session'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { FACES_FROM_REPLIES } from '@/messaging/server/extras'

const db = setupTestDatabase()

const BUSY_MESSAGES = 100_000
const BUSY_EDITS = 200
const OTHER_CHANNELS_WITH_MESSAGES = 100
const PUBLIC_CHANNELS = 600
const MEMBERS_EACH = 200
const PEOPLE = 300
const MY_CHANNELS = 200
const GUESTS_ELSEWHERE = 3000
const MY_DMS = 20
const DESIGN_LIMIT_MS = 1000

/** Row-level security is off in the test env by default; a deployed app enforces it. */
const env = createTestEnv({ TENANT_SCOPE_MODE: 'enforce' })

interface Statement {
  text: string
  params: unknown[]
}
interface PlanNode {
  'Node Type': string
  'Relation Name'?: string
  'Index Name'?: string
  'Actual Rows'?: number
  'Actual Loops'?: number
  'Rows Removed by Filter'?: number
  'Rows Removed by Index Recheck'?: number
  'Shared Hit Blocks'?: number
  'Shared Read Blocks'?: number
  Plans?: PlanNode[]
}

const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)]

interface Measured {
  text: string
  ms: number
  blocks: number
  nodes: PlanNode[]
}

/** Rows the statement took from `table`, those it then threw away included. */
const rowsRead = ({ nodes }: Measured, table: string) =>
  nodes
    .filter(n => n['Relation Name'] === table && n['Node Type'] !== 'ModifyTable')
    .reduce(
      (sum, n) =>
        sum +
        ((n['Actual Rows'] ?? 0) +
          (n['Rows Removed by Filter'] ?? 0) +
          (n['Rows Removed by Index Recheck'] ?? 0)) *
          (n['Actual Loops'] ?? 0),
      0
    )

const scansWholeTable = ({ nodes }: Measured, table: string) =>
  nodes.some(n => n['Relation Name'] === table && n['Node Type'].includes('Seq Scan'))

const sent: Statement[] = []
const report: string[] = []
let tenantId = ''
/** Another workspace, with many guests. */
let elsewhere = ''
let busyId = ''
let userIds: string[] = []
let headers: Record<string, string> = {}
/** The organisation's own handle, as a request has it. */
const scoped = () => tenantDatabase(db, tenantId, 'enforce')

/** A captured statement as drizzle's `sql`: its text, with each `$n` bound to its value again. */
const replay = (before: string, { text, params }: Statement) =>
  sql.join([
    sql.raw(before),
    ...text
      .split(/\$(\d+)/)
      .map((part, i) => (i % 2 ? sql`${params[Number(part) - 1]}` : sql.raw(part))),
  ])

/** One request through the app: its answer, how long it took, and the plan of each statement. */
async function measure<T>(label: string, path: string, body?: unknown) {
  sent.length = 0
  const started = performance.now()
  const res = await request(
    `/api/messaging${path}`,
    { method: body === undefined ? 'GET' : 'POST', headers },
    { env, json: body }
  )
  const ms = performance.now() - started
  expect(res.status, label).toBeLessThan(300)
  const answer = await json<T>(res)
  const count = sent.length
  const statements = sent.filter(s => s.text.includes('"messaging_'))
  expect(statements.length, label).toBeGreaterThan(0)

  const queries: Measured[] = []
  for (const statement of statements) {
    const { text } = statement
    // A write is planned and not run again.
    const analyze = /^\s*select/i.test(text) ? 'analyze, buffers, ' : ''
    const [row] = rows<{ 'QUERY PLAN': { Plan: PlanNode; 'Execution Time'?: number }[] }>(
      await scoped().execute(replay(`explain (${analyze}format json) `, statement))
    )
    const explained = row?.['QUERY PLAN'][0]
    if (!explained) throw new Error(`${label}: no plan`)
    queries.push({
      text,
      ms: explained['Execution Time'] ?? 0,
      blocks:
        (explained.Plan['Shared Hit Blocks'] ?? 0) + (explained.Plan['Shared Read Blocks'] ?? 0),
      nodes: nodesOf(explained.Plan),
    })
  }

  const most = (table: string) => Math.max(0, ...queries.map(q => rowsRead(q, table)))
  report.push(
    `${label}: ${ms.toFixed(0)} ms; ${queries.length} statements, ` +
      `${queries.reduce((n, q) => n + q.ms, 0).toFixed(1)} ms in the database; most rows read: ` +
      `messages ${most('messaging_messages')}, members ${most('messaging_channel_members')}; ` +
      `most blocks ${Math.max(...queries.map(q => q.blocks))}`
  )
  expect(ms, `${label}: wall clock`).toBeLessThan(DESIGN_LIMIT_MS)
  return { answer, queries, count }
}

/** No statement scans the messages, and none reads more of them than `rows`. */
function expectBounded(queries: Measured[], page: number) {
  for (const query of queries) {
    // The faces on a thread's row are found among its latest replies: a few for each original.
    const faces = query.text.includes('cross join lateral')
    const rows = faces ? page * FACES_FROM_REPLIES : page
    expect(scansWholeTable(query, 'messaging_messages'), query.text).toBe(false)
    expect(rowsRead(query, 'messaging_messages'), query.text).toBeLessThanOrEqual(rows)
  }
}

async function seed() {
  tenantId = (await createTestTenant(db)).id
  const stamp = crypto.randomUUID()
  const people = await db
    .insert(users)
    .values(
      Array.from({ length: PEOPLE }, (_, i) => ({
        email: `perf-${i}-${stamp}@example.test`,
        name: `Person ${String(i).padStart(3, '0')}`,
      }))
    )
    .returning({ id: users.id })
  userIds = people.map(p => p.id)
  for (const id of userIds) await linkUserToTenant(db, id, tenantId, 'member')
  const me = userIds[0] as string
  headers = sessionCookieHeader(await createTestSession(db, me, tenantId))
  const everyone = sql`array[${sql.join(
    userIds.map(id => sql`${id}`),
    sql`, `
  )}]::uuid[]`

  // Channel 0 is the busy one; `busy` sorts before the `c-…` names, so Browse shows it first.
  await db.execute(sql`
    insert into messaging_channels (tenant_id, kind, name, created_by_user_id)
    select ${tenantId}, 'public',
      case when g = 0 then 'busy' else 'c-' || lpad(g::text, 4, '0') end, ${me}
    from generate_series(0, ${PUBLIC_CHANNELS - 1}::int) g`)
  // Each channel has its own 200 of the 300 people; `me` is in the first 201 and no other.
  await db.execute(sql`
    insert into messaging_channel_members (tenant_id, channel_id, user_id)
    select c.tenant_id, c.id, (${everyone})[1 + 1 + ((c.n + g) % ${PEOPLE - 1}::int)]
    from (
      select id, tenant_id, (row_number() over (order by name) - 1)::int as n
      from messaging_channels where tenant_id = ${tenantId}
    ) c, generate_series(1, ${MEMBERS_EACH}::int) g`)
  await db.execute(sql`
    insert into messaging_channel_members (tenant_id, channel_id, user_id)
    select tenant_id, id, ${me} from messaging_channels
    where tenant_id = ${tenantId}
    order by name limit ${MY_CHANNELS + 1}`)
  await db.execute(sql`
    with dm as (
      insert into messaging_channels (tenant_id, kind, dm_key)
      select ${tenantId}, 'dm', 'perf-' || g from generate_series(1, ${MY_DMS}::int) g
      returning id, tenant_id, substr(dm_key, 6)::int as n
    )
    insert into messaging_channel_members (tenant_id, channel_id, user_id)
    select tenant_id, id, person from dm,
      lateral (values (${me}::uuid), ((${everyone})[1 + n])) v(person)`)

  const [busy] = rows<{ id: string }>(
    await db.execute(sql`
      select id from messaging_channels where tenant_id = ${tenantId} and name = 'busy'`)
  )
  busyId = busy?.id ?? ''

  // A year, oldest first, the busy channel's messages lying among the others' as they would.
  const perOther = BUSY_MESSAGES / OTHER_CHANNELS_WITH_MESSAGES
  await db.execute(sql`
    insert into messaging_messages
      (tenant_id, channel_id, author_user_id, client_id, seq, rev, body, created_at)
    select ${tenantId}, m.channel_id, (${everyone})[1 + (m.seq % ${PEOPLE}::int)],
      gen_random_uuid(), m.seq, m.seq, repeat('words of a message ', 6),
      now() - interval '365 days' + (m.at * interval '365 days' / ${BUSY_MESSAGES}::int)
    from (
      select ${busyId}::uuid as channel_id, g as seq, g as at
      from generate_series(1, ${BUSY_MESSAGES}::int) g
      union all
      select c.id, g, g * ${OTHER_CHANNELS_WITH_MESSAGES}::int
      from (
        select id from messaging_channels
        where tenant_id = ${tenantId} and name like 'c-%'
        order by name limit ${OTHER_CHANNELS_WITH_MESSAGES}
      ) c, generate_series(1, ${perOther}::int) g
    ) m
    order by m.at`)
  // Old messages edited lately: their `rev` is new and their `seq` is not.
  await db.execute(sql`
    update messaging_messages
    set rev = ${BUSY_MESSAGES}::int + seq / ${BUSY_MESSAGES / BUSY_EDITS}::int, edited_at = now()
    where tenant_id = ${tenantId} and channel_id = ${busyId}
      and seq % ${BUSY_MESSAGES / BUSY_EDITS}::int = 0`)
  // Another workspace has many guests. Statistics are of all workspaces together, so Postgres expects many here too.
  elsewhere = (await createTestTenant(db)).id
  await db.execute(sql`
    with g as (
      insert into users (email, name)
      select 'perf-guest-' || n || '-' || ${stamp}, 'Guest' from generate_series(1, ${GUESTS_ELSEWHERE}::int) n
      returning id
    )
    insert into tenant_users (tenant_id, user_id, role) select ${elsewhere}, id, 'guest' from g`)
  // Before the next statement too: without statistics it took a minute.
  await db.execute(
    sql`analyze messaging_channels, messaging_channel_members, messaging_messages, users, tenant_users`
  )
  await db.execute(sql`
    update messaging_channels c set last_seq = m.seq, last_rev = m.rev
    from (
      select channel_id, max(seq) as seq, max(rev) as rev from messaging_messages
      where tenant_id = ${tenantId} group by channel_id
    ) m
    where c.tenant_id = ${tenantId} and c.id = m.channel_id`)
}

const THREADED = 60
const REPLIES_EACH = 3
const REACTORS = 30
const LONG_THREAD = 10_000
const MY_THREADS = 500
const MY_MENTIONS = 2000
let longRootId = ''

/**
 * Conversation on top of the year: the newest messages with threads, reactions and mentions, one
 * very long thread, and a person in many threads and often mentioned. Replies take an old `rev`, so
 * the measurements of what changed lately stand.
 */
async function seedConversations() {
  const me = userIds[0] as string
  const newest = BUSY_MESSAGES - THREADED
  await db.execute(sql`
    update messaging_messages set body = ${`<@${userIds[2]}> and <@${userIds[3]}> words`}
    where tenant_id = ${tenantId} and channel_id = ${busyId} and seq > ${newest}`)
  const reply = (roots: ReturnType<typeof sql>, each: number) =>
    db.execute(sql`
      insert into messaging_messages
        (tenant_id, channel_id, author_user_id, client_id, root_id, seq, rev, body)
      select r.tenant_id, r.channel_id, ${userIds[1]}, gen_random_uuid(), r.id, g, 1, 'a reply'
      from messaging_messages r, generate_series(1, ${each}::int) g
      where r.tenant_id = ${tenantId} and r.channel_id = ${busyId} and r.root_id is null
        and ${roots}`)
  await reply(sql`r.seq > ${newest}`, REPLIES_EACH)
  await reply(sql`r.seq = 1000`, LONG_THREAD)
  await reply(sql`r.seq between 2001 and ${2000 + MY_THREADS}`, 1)
  await db.execute(sql`
    update messaging_messages r
    set reply_count = x.n, last_reply_seq = x.n, last_reply_at = now() - (r.seq % 1000) * interval '1 s'
    from (
      select root_id, count(*)::int as n from messaging_messages
      where tenant_id = ${tenantId} and channel_id = ${busyId} and root_id is not null
      group by root_id
    ) x
    where r.tenant_id = ${tenantId} and r.channel_id = ${busyId} and r.id = x.root_id`)
  await db.execute(sql`
    insert into messaging_thread_members (tenant_id, channel_id, root_id, user_id)
    select tenant_id, channel_id, id, ${me} from messaging_messages
    where tenant_id = ${tenantId} and channel_id = ${busyId} and root_id is null
      and last_reply_seq > 0`)
  const reactors = sql.join(
    userIds.slice(1, REACTORS + 1).map(id => sql`${id}`),
    sql`, `
  )
  await db.execute(sql`
    insert into messaging_reactions (tenant_id, channel_id, message_id, user_id, emoji)
    select m.tenant_id, m.channel_id, m.id, person, emoji
    from messaging_messages m, unnest(array[${reactors}]::uuid[]) person,
      unnest(array['👍', '🎉']) emoji
    where m.tenant_id = ${tenantId} and m.channel_id = ${busyId} and m.root_id is null
      and m.seq > ${newest}`)
  // Reactions elsewhere too, so a page's are not the whole table.
  await db.execute(sql`
    insert into messaging_reactions (tenant_id, channel_id, message_id, user_id, emoji)
    select tenant_id, channel_id, id, ${me}, '👍' from messaging_messages
    where tenant_id = ${tenantId} and channel_id = ${busyId} and root_id is null
      and seq between 10001 and 30000`)
  await db.execute(sql`
    insert into messaging_mentions
      (tenant_id, channel_id, message_id, user_id, seq, via_channel, created_at)
    select tenant_id, channel_id, id, ${me}, seq, false, created_at
    from messaging_messages
    where tenant_id = ${tenantId} and channel_id = ${busyId} and root_id is null
      and seq between 3001 and ${3000 + MY_MENTIONS}`)
  // Others block people, and the caller nobody: so nothing of the messages is to be read for it.
  await db.execute(sql`
    insert into messaging_blocks (tenant_id, user_id, blocked_user_id)
    select a.tenant_id, a.user_id, b.user_id
    from (select tenant_id, user_id from tenant_users
      where tenant_id = ${tenantId} and user_id <> ${me} order by user_id limit 60) a
    join (select tenant_id, user_id from tenant_users
      where tenant_id = ${tenantId} order by user_id desc limit 60) b
      on b.tenant_id = a.tenant_id and b.user_id <> a.user_id`)
  await db.execute(
    sql`analyze messaging_messages, messaging_thread_members, messaging_reactions, messaging_mentions, messaging_blocks`
  )
  const [long] = rows<{ id: string }>(
    await db.execute(sql`
      select id from messaging_messages
      where tenant_id = ${tenantId} and channel_id = ${busyId} and root_id is null and seq = 1000`)
  )
  longRootId = long?.id ?? ''
}

beforeAll(async () => {
  let t = performance.now()
  const lap = (what: string) => {
    report.push(`${what}: ${((performance.now() - t) / 1000).toFixed(1)} s`)
    t = performance.now()
  }
  await seed()
  lap('seed')
  await seedConversations()
  lap('seed conversations')
  // The app is built at its first request: not part of what is timed.
  await request('/api/messaging/channels', { headers }, { env })
  // Every statement the app's handle runs, scoped ones and transactions' included.
  const prepared = PostgresJsPreparedQuery.prototype
  const execute = prepared.execute
  vi.spyOn(prepared, 'execute').mockImplementation(function (this: typeof prepared, values) {
    const { queryString, params } = this as unknown as { queryString: string; params: unknown[] }
    sent.push({ text: queryString, params })
    return execute.call(this, values)
  })
}, 120_000)

afterAll(async () => {
  vi.restoreAllMocks()
  const started = performance.now()
  // The messages first: each deleted person would otherwise search them for what they wrote.
  await db.execute(sql`delete from messaging_messages where tenant_id = ${tenantId}`)
  const guests = db
    .select({ id: tenantUsers.userId })
    .from(tenantUsers)
    .where(eq(tenantUsers.tenantId, elsewhere))
  await db.delete(users).where(inArray(users.id, guests))
  await db.delete(tenants).where(inArray(tenants.id, [tenantId, elsewhere]))
  await db.delete(users).where(inArray(users.id, userIds))
  report.push(`clean up: ${((performance.now() - started) / 1000).toFixed(1)} s`)
  process.stdout.write(`${report.join('\n')}\n`)
}, 120_000)

const PAGE = MESSAGE_PAGE_DEFAULT
const MIDDLE = BUSY_MESSAGES / 2

describe('a channel with a year of messages', () => {
  it('R12 is measured with row-level security on', async () => {
    const seen = rows(
      await scoped().execute(sql`
        select current_user as role, count(*)::int as tenants
        from (select distinct tenant_id from messaging_messages) t`)
    )
    expect(seen).toEqual([{ role: 'rocketflare_app', tenants: 1 }])
  })

  it('R12 opens at the newest page by reading one page', async () => {
    const { answer, queries } = await measure<MessagePage>('newest', `/channels/${busyId}/messages`)
    expect(answer.items.at(-1)?.seq).toBe(BUSY_MESSAGES)
    expect(answer.items).toHaveLength(PAGE)
    expectBounded(queries, PAGE + 1)
  })

  it.each([
    ['before', MIDDLE - PAGE],
    ['after', MIDDLE + 1],
    ['around', MIDDLE - PAGE / 2],
  ])('R12 loads a page %s a message in the middle by reading one page', async (way, first) => {
    const { answer, queries } = await measure<MessagePage>(
      way,
      `/channels/${busyId}/messages?${way}=${MIDDLE}`
    )
    expect(answer.items).toHaveLength(PAGE)
    expect(answer.items[0]?.seq).toBe(first)
    expectBounded(queries, PAGE + 1)
  })

  it('R12 answers the changes since a recent rev by reading only those', async () => {
    const since = BUSY_MESSAGES + BUSY_EDITS - 20
    const { answer, queries } = await measure<MessageChanges>(
      'changes, recent',
      `/channels/${busyId}/changes?since=${since}`
    )
    expect(answer.items).toHaveLength(20)
    expectBounded(queries, 20)
  })

  it('R12 answers reset to a very old rev without reading the channel', async () => {
    const { answer, queries } = await measure<MessageChanges>(
      'changes, reset',
      `/channels/${busyId}/changes?since=0`
    )
    expect(answer).toMatchObject({ reset: true, items: [] })
    expectBounded(queries, MESSAGE_CHANGES_MAX + 1)
  })

  it('R12 lists a person’s many conversations and their unread without reading a message', async () => {
    const { answer, queries } = await measure<ChannelListResponse>('channel list', '/channels')
    const mine = MY_CHANNELS + 1 + MY_DMS
    expect(answer.items).toHaveLength(mine)
    expect(answer.items.filter(c => c.unread).length).toBeGreaterThan(0)
    expectBounded(queries, 0)
    for (const query of queries) {
      expect(scansWholeTable(query, 'messaging_channel_members'), query.text).toBe(false)
      // Their own memberships, or the other person in each direct message.
      expect(rowsRead(query, 'messaging_channel_members'), query.text).toBeLessThanOrEqual(
        mine + MY_DMS
      )
    }
  })

  it.each([
    ['first page', ''],
    ['last page', `?page=${PUBLIC_CHANNELS / 50}&pageSize=50`],
  ])('R12 browses the %s counting only the members of the channels on it', async (label, query) => {
    const { answer, queries } = await measure<BrowseChannelsResponse>(
      `browse, ${label}`,
      `/channels/browse${query}`
    )
    expect(answer.pagination.total).toBe(PUBLIC_CHANNELS)
    expect(answer.items.length).toBeGreaterThan(0)
    const onThePage = answer.items.reduce((sum, c) => sum + c.memberCount, 0)
    for (const q of queries) {
      expect(rowsRead(q, 'messaging_channel_members'), q.text).toBeLessThanOrEqual(onThePage)
    }
  })

  it('R12 sends into the busy channel without reading its history', async () => {
    const { queries } = await measure('send', `/channels/${busyId}/messages`, {
      clientId: crypto.randomUUID(),
      body: 'one more',
    })
    expectBounded(queries, 1)
  })
})

describe('threads, reactions and mentions on top of it', () => {
  const before = `before=${BUSY_MESSAGES + 1}`

  it('R1 R2 R3: a page costs the same number of queries for 5 messages as for 50', async () => {
    const path = `/channels/${busyId}/messages?${before}`
    const few = await measure<MessagePage>('page of 5', `${path}&limit=5`)
    const many = await measure<MessagePage>('page of 50', `${path}&limit=${PAGE}`)
    expect(many.answer.items).toHaveLength(PAGE)
    for (const message of many.answer.items) {
      expect(message.thread?.replyCount).toBe(REPLIES_EACH)
      expect(message.reactions.map(r => [r.count, r.names.length])).toEqual([
        [REACTORS, 10],
        [REACTORS, 10],
      ])
      expect(message.mentions).toHaveLength(2)
    }
    expect(many.count).toBe(few.count)
    expectBounded(many.queries, PAGE + 1)
    for (const q of many.queries)
      expect(rowsRead(q, 'messaging_reactions'), q.text).toBeLessThanOrEqual(PAGE * REACTORS * 2)
  })

  it.each([
    ['newest', '', LONG_THREAD - PAGE + 1],
    ['middle', `?around=${LONG_THREAD / 2}`, LONG_THREAD / 2 - PAGE / 2],
    ['start', '?after=0', 1],
  ])('R1: the %s of a 10,000-reply thread reads one page', async (label, query, first) => {
    const { answer, queries } = await measure<ThreadPage>(
      `thread, ${label}`,
      `/channels/${busyId}/messages/${longRootId}/thread${query}`
    )
    expect(answer.items).toHaveLength(PAGE)
    expect(answer.items[0]?.seq).toBe(first)
    expectBounded(queries, PAGE + 1)
  })

  it('R3: the Mentions list reads one page of messages', async () => {
    const few = await measure<MentionListResponse>('mentions, 5', '/mentions?pageSize=5')
    const many = await measure<MentionListResponse>('mentions, 50', '/mentions?pageSize=50')
    expect(many.answer.pagination.total).toBe(MY_MENTIONS)
    expect(many.answer.unreadCount).toBe(MY_MENTIONS)
    expect(many.answer.items).toHaveLength(50)
    expect(many.count).toBe(few.count)
    expectBounded(many.queries, 51)
    // Whatever Postgres knows of the tables: who blocks nobody has no message read to count their mentions.
    const counted = many.queries.filter(q => q.text.startsWith('select count(*), (count(*) filter'))
    expect(counted).toHaveLength(1)
    for (const q of counted) expect(rowsRead(q, 'messaging_messages'), q.text).toBe(0)
  })

  it('R11: says who may use @channel counting at most 51 members of each channel', async () => {
    // Someone else's channels, so nothing but the count settles it.
    const mine = headers
    headers = sessionCookieHeader(await createTestSession(db, userIds[1] as string, tenantId))
    const { answer, queries } = await measure<ChannelListResponse>(
      'channel list, not the creator',
      '/channels'
    )
    headers = mine
    expect(answer.items.length).toBeGreaterThan(300)
    expect(answer.items.every(c => c.kind === 'dm' || !c.canMentionChannel)).toBe(true)
    for (const q of queries)
      expect(rowsRead(q, 'messaging_channel_members'), q.text).toBeLessThanOrEqual(
        answer.items.length * 52
      )
  })
})
