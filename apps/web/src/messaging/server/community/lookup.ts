/** For where there is a channel's id and no row: it never changes into or out of being a community one. */
import { and, eq } from 'drizzle-orm'
import { messagingChannels } from '../../db/schema'
import type { Db } from '../store'

export async function isCommunity(db: Db, tenantId: string, channelId: string): Promise<boolean> {
  const c = messagingChannels
  const [found] = await db
    .select({ isCommunity: c.isCommunity })
    .from(c)
    .where(and(eq(c.tenantId, tenantId), eq(c.id, channelId)))
  return found?.isCommunity ?? false
}
