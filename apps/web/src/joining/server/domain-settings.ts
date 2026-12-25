/** The workspace's own tie, as its owners and admins see and remove it. */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { WORKSPACE_DOMAIN_SUBJECT, type WorkspaceDomain } from '@rocketflare/shared/joining/index'
import { eq } from 'drizzle-orm'
import { joiningDomains } from '../db/schema'

export async function getWorkspaceDomain(ctx: RequestCtx): Promise<WorkspaceDomain> {
  ctx.guard('manage', WORKSPACE_DOMAIN_SUBJECT)
  const [row] = await ctx.db
    .select({ domain: joiningDomains.domain })
    .from(joiningDomains)
    .where(eq(joiningDomains.tenantId, ctx.tenantId))
    .orderBy(joiningDomains.domain)
  return { domain: row?.domain ?? null }
}

/** Colleagues wait for approval again; nobody loses access. */
export async function removeWorkspaceDomain(ctx: RequestCtx): Promise<void> {
  ctx.guard('manage', WORKSPACE_DOMAIN_SUBJECT)
  await ctx.db.delete(joiningDomains).where(eq(joiningDomains.tenantId, ctx.tenantId))
}
