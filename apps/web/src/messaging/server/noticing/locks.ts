/**
 * Whoever turns a switch off waits for a reading that is being written, and then deletes what it wrote. A reading that
 * writes later waits for them, and finds the switch off. Held until the transaction ends.
 */
import { sql } from 'drizzle-orm'
import type { Db } from '../store'

const homeKey = (tenantId: string, userId: string) => `notice-home:${tenantId}:${userId}`
const workspaceKey = (tenantId: string) => `notice-workspace:${tenantId}`

const hold = (tx: Db, key: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`)

/** Before a person's own switch is turned, or they are taken out of a conversation. */
export const holdPerson = (tx: Db, tenantId: string, userId: string) =>
  hold(tx, homeKey(tenantId, userId))
/** Before the workspace's switches are turned. */
export const holdWorkspace = (tx: Db, tenantId: string) => hold(tx, workspaceKey(tenantId))

/** Before a reading writes for these people, or suggests a decision. Readings do not wait for each other. */
export async function shareSwitches(
  tx: Db,
  tenantId: string,
  { userIds, decisions }: { userIds: readonly string[]; decisions: boolean }
): Promise<void> {
  const keys = [...userIds].sort().map(id => homeKey(tenantId, id))
  if (!keys.length && !decisions) return
  keys.push(workspaceKey(tenantId))
  await tx.execute(
    sql`select pg_advisory_xact_lock_shared(hashtextextended(k, 0))
      from unnest(array[${sql.join(
        keys.map(key => sql`${key}`),
        sql`, `
      )}]::text[]) as k`
  )
}
