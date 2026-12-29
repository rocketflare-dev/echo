/** One person of the workspace, as anyone in it may see them. */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import type { Profile } from '@rocketflare/shared/profiles/index'
import { and, eq, sql } from 'drizzle-orm'
import { belongsToWorkspace, requireWorkspaceMember } from '../access'
import { personColumns } from '../channels/service'
import { knownTo, toldAboutTo } from '../guests/rules'

/**
 * Found through their membership of the caller's workspace, never by their id alone. So someone of
 * another workspace, someone who has left, a visiting platform admin and an id nobody has are the
 * same 404, and none of them can be told from another.
 */
export async function getProfile(ctx: RequestCtx, userId: string): Promise<Profile> {
  await requireWorkspaceMember(ctx)
  const [person] = await ctx.db
    .select({
      ...personColumns(ctx),
      // To a guest who only shares community channels with them, an owner or admin is a member like any other.
      role: sql<Profile['role']>`case
        when ${toldAboutTo(ctx, tenantUsers.userId)} or ${tenantUsers.role} = ${GUEST_ROLE}
        then ${tenantUsers.role}::text else 'member' end`,
    })
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        eq(tenantUsers.userId, userId),
        belongsToWorkspace,
        knownTo(ctx, tenantUsers.userId)
      )
    )
    .limit(1)
  if (!person) ctx.notFound('Person not found')
  return person
}
