/** One workspace of the profile's size, made once and found again after. */
import { rows } from '@rocketflare/kit-sdk/db'
import { tenants } from '@rocketflare/kit-sdk/schema-symbols'
import { createTestTenant, type setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import { eq, sql } from 'drizzle-orm'
import { profile } from './profiles'

const READY_NAME = 'Load test, ready'

export interface Workspace {
  tenantId: string
  busyId: string
  /** In the busy channel, in a fixed order. */
  members: string[]
}

type Db = ReturnType<typeof setupTestDatabase>

async function make(db: Db): Promise<void> {
  const size = profile()
  // A seed that was cut short is unfinished: its workspace never got the name, and goes first.
  await db.delete(tenants).where(eq(tenants.name, 'Load test, seeding'))
  const { id } = await createTestTenant(db, { name: 'Load test, seeding' })
  const run = (query: ReturnType<typeof sql>) => db.execute(query)
  const stamp = crypto.randomUUID()
  await run(sql`
    with u as (
      insert into users (email, name)
      select 'load-' || g || ${`-${stamp}@example.test`}, 'Person ' || lpad(g::text, 3, '0')
      from generate_series(1, ${size.people}::int) g returning id
    )
    insert into tenant_users (tenant_id, user_id, role) select ${id}, id, 'member' from u`)
  const people = sql`(select user_id, (row_number() over (order by user_id) - 1)::int as n
    from tenant_users where tenant_id = ${id})`
  const channels = sql`(select id, tenant_id, (row_number() over (order by name) - 1)::int as n
    from messaging_channels where tenant_id = ${id})`
  // `a-busy` sorts first, so it is channel 0.
  await run(sql`
    insert into messaging_channels (tenant_id, kind, name)
    select ${id}, (case when g % 4 = 3 then 'private' else 'public' end)::messaging_channel_kind,
      case when g = 0 then 'a-busy' else 'c-' || lpad(g::text, 4, '0') end
    from generate_series(0, ${size.channels - 1}::int) g`)
  await run(sql`
    insert into messaging_channel_members (tenant_id, channel_id, user_id)
    select c.tenant_id, c.id, p.user_id from ${channels} c, ${people} p
    where (c.n = 0 and p.n < ${size.busyMembers}::int)
      or (c.n > 0 and (c.n * 7 + p.n * 11) % ${size.channels}::int < ${size.channelsEach - 1}::int)`)
  // Already indexed, so nothing is due. One in ten has a thread's worth of text.
  await run(sql`
    insert into messaging_messages
      (tenant_id, channel_id, author_user_id, client_id, seq, rev, body, index_due_rev, created_at)
    select ${id}, c.id, p.user_id, gen_random_uuid(), m.seq, m.seq,
      repeat('words of a message ', 1 + m.at % 10), null,
      now() - interval '365 days' + m.at * interval '30 seconds'
    from (
      select 0 as channel, g as seq, g * 4 as at from generate_series(1, ${size.busyMessages}::int) g
      union all
      select 1 + g % ${size.channels - 1}::int, 1 + g / ${size.channels - 1}::int, g
      from generate_series(0, ${size.messages - size.busyMessages - 1}::int) g
    ) m
    join ${channels} c on c.n = m.channel
    join ${people} p on p.n = m.at % ${size.people}::int
    order by m.at`)
  await run(sql`analyze`)
  await run(sql`
    update messaging_channels c set last_seq = m.seq, last_rev = m.seq
    from (select channel_id, max(seq) as seq from messaging_messages
      where tenant_id = ${id} group by channel_id) m
    where c.id = m.channel_id`)
  await run(sql`
    update messaging_channel_members m set last_read_seq = c.last_seq
    from messaging_channels c where c.id = m.channel_id and m.tenant_id = ${id}`)
  await run(sql`vacuum analyze`)
  await db.update(tenants).set({ name: READY_NAME }).where(eq(tenants.id, id))
}

export async function workspace(db: Db): Promise<Workspace> {
  const find = () => db.select({ id: tenants.id }).from(tenants).where(eq(tenants.name, READY_NAME))
  let [found] = await find()
  if (!found) {
    await make(db)
    ;[found] = await find()
  }
  if (!found) throw new Error('load test: no workspace')
  const members = rows<{ channel_id: string; user_id: string }>(
    await db.execute(sql`
      select m.channel_id, m.user_id from messaging_channel_members m
      join messaging_channels c on c.id = m.channel_id
      where c.tenant_id = ${found.id} and c.name = 'a-busy' order by m.user_id`)
  )
  return {
    tenantId: found.id,
    busyId: members[0]?.channel_id ?? '',
    members: members.map(m => m.user_id),
  }
}
