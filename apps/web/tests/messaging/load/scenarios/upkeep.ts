import { rows, tenantDatabase } from '@rocketflare/kit-sdk/db'
import { type SQL, sql } from 'drizzle-orm'
import type { Metric, Scenario } from '../world'

export default {
  id: 'upkeep',
  title: 'Work behind the scenes',
  about:
    'How much of the database two background jobs read: the hourly check for answers from Echo that never finished, and removing a person’s account. A block is 8 KB.',
  async run({ db, tenantId }) {
    const blocks = async (on: Pick<typeof db, 'execute'>, query: SQL) => {
      const [row] = rows<{ 'QUERY PLAN': { Plan: Record<string, number> }[] }>(
        await on.execute(sql`explain (analyze, buffers, format json) ${query}`)
      )
      const plan = row?.['QUERY PLAN'][0]?.Plan ?? {}
      return (plan['Shared Hit Blocks'] ?? 0) + (plan['Shared Read Blocks'] ?? 0)
    }
    const metrics: Metric[] = [
      {
        key: 'upkeep.echo-sweep',
        label: 'Hourly check of Echo’s answers',
        unit: 'blocks',
        // `server/echo/settled-sweep.ts`
        value: await blocks(
          tenantDatabase(db, tenantId, 'enforce'),
          sql`select channel_id, echo_question_id from messaging_messages
            where tenant_id = ${tenantId} and echo_state = 'thinking' and deleted_at is null
              and created_at < now() - interval '30 minutes' limit 500`
        ),
        better: 'lower',
      },
      {
        key: 'upkeep.delete-person',
        label: 'Finding a deleted person’s messages',
        unit: 'blocks',
        // What the foreign key runs. Someone who wrote nothing: what it costs to find that out.
        value: await blocks(
          db,
          sql`select 1 from messaging_messages where author_user_id = ${crypto.randomUUID()}`
        ),
        better: 'lower',
      },
    ]
    return metrics
  },
} satisfies Scenario
