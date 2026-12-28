/** One person of the workspace, as anyone in it may see them. */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import type { Profile } from '@rocketflare/shared/profiles/index'
import { and, eq } from 'drizzle-orm'
import { belongsToWorkspace, requireWorkspaceMember } from '../access'
import { personColumns } from '../channels/service'
import { knownTo } from '../guests/rules'

/**
 * Found through their membership of the caller's workspace, never by their id alone. So someone of
 * another workspace, someone who has left, a visiting platform admin and an id nobody has are the
 * same 404, and none of them can be told from another.
 */
export async function getProfile(ctx: RequestCtx, userId: string): Promise<Profile> {
  await requireWorkspaceMember(ctx)
  const [person] = await ctx.db
    .select({ ...personColumns(ctx), role: tenantUsers.role })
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
