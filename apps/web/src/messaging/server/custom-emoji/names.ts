/** Whether the workspace has an emoji by a name. It imports nothing of the service, so reactions may ask. */
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { and, eq } from 'drizzle-orm'
import { messagingEmoji } from '../../db/schema'
import type { Db } from '../store'

export async function hasEmoji(db: Db, ctx: PersonCtx, name: string): Promise<boolean> {
  const [row] = await db
    .select({ id: messagingEmoji.id })
    .from(messagingEmoji)
    .where(and(eq(messagingEmoji.tenantId, ctx.tenantId), eq(messagingEmoji.name, name)))
    .limit(1)
  return row !== undefined
}
