/** The people the caller has blocked in this workspace (`@rocketflare/shared/blocking/index`). */
import { nudgeUsers, realtimeEvent } from '@rocketflare/kit-sdk/events'
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { MESSAGING_BLOCKS_ENTITY } from '@rocketflare/shared/blocking/index'
import type { Person } from '@rocketflare/shared/channels/index'
import { and, asc, eq } from 'drizzle-orm'
import { messagingBlocks } from '../../db/schema'
import { belongsToWorkspace, requireMemberOfRequest, requireWorkspaceMember } from '../access'
import { personColumns } from '../channels/service'
import { knownTo } from '../guests/rules'
import { nudgeMentioned } from '../nudges'

/** For the caller's own request; an agent's tools ask `listBlocks`. */
export async function ownBlocks(ctx: RequestCtx): Promise<Person[]> {
  requireMemberOfRequest(ctx)
  return blocksOf(ctx)
}

export async function listBlocks(ctx: PersonCtx): Promise<Person[]> {
  await requireWorkspaceMember(ctx)
  return blocksOf(ctx)
}

async function blocksOf(ctx: PersonCtx): Promise<Person[]> {
  const b = messagingBlocks
  return ctx.db
    .select(personColumns(ctx))
    .from(b)
    .innerJoin(users, eq(users.id, b.blockedUserId))
    .where(
      and(eq(b.tenantId, ctx.tenantId), eq(b.userId, ctx.userId), knownTo(ctx, b.blockedUserId))
    )
    .orderBy(asc(users.name), asc(users.email))
}

/** The caller's own devices alone: the person blocked is told nothing. */
function tellCaller(ctx: RequestCtx): void {
  nudgeUsers(
    ctx.realtime,
    [ctx.userId],
    realtimeEvent('entity.changed', ctx.tenantId, { entity: MESSAGING_BLOCKS_ENTITY })
  )
  // Their mentions leave the list and its counts, or come back.
  nudgeMentioned(ctx, [ctx.userId])
}

export async function blockPerson(ctx: RequestCtx, userId: string): Promise<void> {
  await requireWorkspaceMember(ctx)
  const target = userId.toLowerCase()
  if (target === ctx.userId) ctx.badRequest('You cannot block yourself', 'cannot_block_yourself')
  // Found through their membership, as a profile is: anyone else is the same 404.
  const [person] = await ctx.db
    .select({ userId: tenantUsers.userId })
    .from(tenantUsers)
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        eq(tenantUsers.userId, target),
        belongsToWorkspace,
        knownTo(ctx, tenantUsers.userId)
      )
    )
    .limit(1)
  if (!person) ctx.notFound('Person not found')
  await ctx.db
    .insert(messagingBlocks)
    .values({ tenantId: ctx.tenantId, userId: ctx.userId, blockedUserId: target })
    .onConflictDoNothing()
  tellCaller(ctx)
}

export async function unblockPerson(ctx: RequestCtx, userId: string): Promise<void> {
  await requireWorkspaceMember(ctx)
  const b = messagingBlocks
  await ctx.db
    .delete(b)
    .where(and(eq(b.tenantId, ctx.tenantId), eq(b.userId, ctx.userId), eq(b.blockedUserId, userId)))
  tellCaller(ctx)
}
