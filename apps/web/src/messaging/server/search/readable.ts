/**
 * `../access.ts`'s rule as a condition, so a search reads what it finds and whether the caller may
 * see it in one query: a public channel, or one they are in now. Their role is never asked, and a
 * visiting platform admin (no membership, or `support`) reads nothing.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { and, eq, exists, or, sql } from 'drizzle-orm'
import { messagingChannelMembers, messagingChannels } from '../../db/schema'
import { belongsToWorkspace } from '../access'

/** The part of a request a search provider is given. */
export type Searcher = Pick<
  RequestCtx,
  'db' | 'config' | 'platform' | 'actor' | 'scope' | 'tenantId' | 'userId'
>

export const searcherBelongs = (ctx: Searcher) =>
  exists(
    ctx.db
      .select({ one: sql`1` })
      .from(tenantUsers)
      .where(
        and(
          eq(tenantUsers.tenantId, ctx.tenantId),
          eq(tenantUsers.userId, ctx.userId),
          belongsToWorkspace
        )
      )
  )

/** For a query with `messaging_channels` in its `from`. */
export const readableBy = (ctx: Searcher) =>
  and(
    eq(messagingChannels.tenantId, ctx.tenantId),
    searcherBelongs(ctx),
    or(
      eq(messagingChannels.kind, 'public'),
      exists(
        ctx.db
          .select({ one: sql`1` })
          .from(messagingChannelMembers)
          .where(
            and(
              eq(messagingChannelMembers.tenantId, ctx.tenantId),
              eq(messagingChannelMembers.channelId, messagingChannels.id),
              eq(messagingChannelMembers.userId, ctx.userId)
            )
          )
      )
    )
  )
