/**
 * Members see a community channel as a public one, so no two of the channels they see that way share a name.
 * The table's index covers public channels alone, so the rest is asked here.
 */
import { and, eq, ne, sql } from 'drizzle-orm'
import { messagingChannels } from '../../db/schema'
import type { Db } from '../store'
import { isOpenToMembers } from './open'

/** `tx` is the transaction that writes the name: two taking one name at once take turns. */
export async function nameIsTaken(
  tx: Db,
  tenantId: string,
  name: string,
  exceptId?: string
): Promise<boolean> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`messaging:name:${tenantId}:${name}`}, 0))`
  )
  const c = messagingChannels
  const [found] = await tx
    .select({ id: c.id })
    .from(c)
    .where(
      and(
        eq(c.tenantId, tenantId),
        eq(c.name, name),
        isOpenToMembers,
        exceptId ? ne(c.id, exceptId) : undefined
      )
    )
    .limit(1)
  return Boolean(found)
}
