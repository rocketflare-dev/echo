/**
 * `../access.ts`'s rule as a condition, so a search reads what it finds and whether the caller may
 * see it in one query: a public channel, or one they are in now; for a guest, only the second. A
 * visiting platform admin (no membership, or `support`) reads nothing.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { and, eq, exists, or, sql } from 'drizzle-orm'
import { messagingChannelMembers, messagingChannels } from '../../db/schema'
import { belongsToWorkspace } from '../access'
import { readsChannel, readsUnjoined } from '../guests/rules'

/** What a search reads of a request: a search list's, a tool's or an agent run's. */
export type Searcher = Pick<
  RequestCtx,
  'db' | 'config' | 'actor' | 'scope' | 'tenantId' | 'userId'
> & { platform: Pick<RequestCtx['platform'], 'ai'> }

/** Whose reach a condition asks about. */
type Reading = Pick<Searcher, 'db' | 'tenantId' | 'userId'>

export const searcherBelongs = (ctx: Reading) =>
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
export const readableBy = (ctx: Reading) =>
  and(
    eq(messagingChannels.tenantId, ctx.tenantId),
    searcherBelongs(ctx),
    readsChannel(ctx),
    or(readsUnjoined(ctx), searcherIsIn(ctx))
  )

/** For a query with `messaging_channels` in its `from`: the searcher has joined it. */
export const searcherIsIn = (ctx: Reading) =>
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
