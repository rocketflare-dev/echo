/**
 * The domain's answer to kit-core's two questions about an email address (`addressJoining`): where a
 * proved one belongs, and what an approval into a new workspace ties. Both cross workspaces by
 * nature: the person has none chosen yet, and a domain is one workspace's across all of them.
 */
import { asDatabaseOwner } from '@rocketflare/kit-sdk/db'
import type { AnyServerDomain } from '@rocketflare/kit-sdk/plugin-types'
import type { Database } from '@rocketflare/kit-sdk/types'
import { companyDomainOf } from '@rocketflare/shared/joining/index'
import { eq } from 'drizzle-orm'
import { joiningDomains } from '../db/schema'

/** `true` when `domain` was free and is now this workspace's. The primary key decides a race. */
async function claimDomain(db: Database, domain: string, tenantId: string): Promise<boolean> {
  const claimed = await db
    .insert(joiningDomains)
    .values({ domain, tenantId })
    .onConflictDoNothing()
    .returning({ domain: joiningDomains.domain })
  return claimed.length > 0
}

/** Endings that are part of the suffix, not the company's name: `acme.co.uk` is Acme. */
const SECOND_LEVEL = new Set(['ac', 'co', 'com', 'edu', 'gov', 'net', 'org'])

/** `acme-labs.test` → `Acme Labs`. */
export function workspaceNameFor(domain: string): string {
  const labels = domain.split('.').slice(0, -1)
  if (labels.length > 1 && SECOND_LEVEL.has(labels.at(-1) ?? '')) labels.pop()
  return (labels.at(-1) ?? domain)
    .split(/[-_]+/)
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

export const addressJoining: NonNullable<AnyServerDomain['addressJoining']> = {
  async place(db, { email, config }) {
    // A public mailbox says nothing about a company, even for a platform admin.
    const domain = companyDomainOf(email)
    if (!domain) return null
    const [tied] = await asDatabaseOwner(db, owner =>
      owner
        .select({ tenantId: joiningDomains.tenantId })
        .from(joiningDomains)
        .where(eq(joiningDomains.domain, domain))
    )
    if (tied) return { join: tied.tenantId }
    // Only a listed platform admin gets a workspace without an approval.
    if (!config.BOOTSTRAP_ADMIN_EMAILS.includes(email)) return null
    return {
      found: {
        name: workspaceNameFor(domain),
        claim: (tx, tenantId) => claimDomain(tx, domain, tenantId),
      },
    }
  },

  async approvedIntoNewTenant(db, { tenantId, email, proved, logger }) {
    const domain = companyDomainOf(email)
    if (!domain) return
    if (!proved) {
      logger.warn({ tenantId }, 'joining: address never verified, no domain tied')
      return
    }
    const claimed = await asDatabaseOwner(db, owner => claimDomain(owner, domain, tenantId))
    logger.info(
      { tenantId, domain },
      claimed ? 'joining: domain tied' : 'joining: domain belongs to another workspace, not tied'
    )
  },
}
