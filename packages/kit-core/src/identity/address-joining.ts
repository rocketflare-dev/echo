/**
 * Joining by email address. A unit says where an address belongs (`UnitAddressJoining`); every
 * write and every refusal is here. Only a sign-in that proved the address calls it: a magic link,
 * or Google's Workspace claim for that domain. A plugin's identity provider, OIDC, dev login and
 * API keys never do.
 *
 * Nothing here fails a sign-in: a fault is logged and the person waits for approval instead.
 *
 * App edit (Echo): a unit may also place someone by the page their sign-in link was asked for on
 * (`UnitLinkJoining`), in a confined role, by an emailed link alone.
 */
import { and, eq, sql } from 'drizzle-orm'
import { recordActivityAs } from '../activity/activity'
import type { CoreConfig } from '../config'
import { asAppDatabase, asDatabaseOwner, type KitDatabase } from '../db/client'
import { isUniqueViolation } from '../http/errors'
import type { Logger } from '../observability/logger'
import { barredFromRejoining } from '../org/departures'
import { isUnitOff } from '../org/internal/domain-switch'
import { createTenantForUser } from '../org/internal/tenant-creation'
import { roleContractsOf, roleMatrixOf } from '../permissions/internal'
import type { HostSlice } from '../platform/host'
import { accessRequests, tenants, tenantUsers, type User, users } from '../schema'
import type { CoreUnit } from '../units/units'
import { hasPendingInvitation, membershipCount } from './admission'
import { markLetIn } from './external-only'

/** The address a sign-in proved, and how. */
export interface ProvedAddress {
  address: string
  by: 'magic_link' | 'google'
}

type JoinLogger = Pick<Logger, 'info' | 'warn' | 'error'>

class AlreadyClaimed extends Error {}

/** The person's waiting request is answered by getting in. */
async function closePendingRequest(db: KitDatabase, user: User): Promise<void> {
  await db
    .update(accessRequests)
    .set({ status: 'approved', userId: user.id, decidedAt: new Date() })
    .where(
      and(
        sql`lower(${accessRequests.email}) = ${user.email.toLowerCase()}`,
        eq(accessRequests.status, 'pending')
      )
    )
}

/** Join `tenantId` as `role` (`member` by a company's domain), unless any rule below says no. */
async function joinTenant(
  db: KitDatabase,
  cfg: CoreConfig,
  host: HostSlice<'features'>,
  unitId: string,
  tenantId: string,
  user: User,
  metadata: { via: 'email_domain' | 'page'; provedBy: ProvedAddress['by'] },
  role: (typeof tenantUsers.$inferInsert)['role'] = 'member'
): Promise<boolean> {
  return asDatabaseOwner(db, owner =>
    owner.transaction(async tx => {
      const [tenant] = await tx
        .select({ status: tenants.status })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
      if (tenant?.status !== 'active') return false
      if (await isUnitOff(tx, tenantId, unitId)) return false
      // Removed, or left: only an invitation or an approval brings them back.
      if (await barredFromRejoining(tx, cfg, tenantId, user)) return false
      // An open invitation may carry another role: it is theirs to accept.
      const roles = roleMatrixOf(host.units)
      if (await hasPendingInvitation(tx, roles, user.email, tenantId)) return false
      const joined = await tx
        .insert(tenantUsers)
        .values({ tenantId, userId: user.id, role })
        .onConflictDoNothing()
        .returning({ userId: tenantUsers.userId })
      if (joined.length === 0) return false
      await markLetIn(tx, user.id)
      await recordActivityAs(
        tx,
        {
          tenantId,
          userId: user.id,
          type: 'member.joined',
          subjectType: 'TenantMember',
          subjectId: user.id,
          metadata: { ...metadata, role },
        },
        null
      )
      await closePendingRequest(tx, user)
      return true
    })
  )
}

/**
 * Put `user` where the address this sign-in proved says they belong. `true` only when this call
 * made them a member. Safe to repeat.
 */
export async function joinByProvedAddress(
  db: KitDatabase,
  cfg: CoreConfig,
  logger: JoinLogger,
  host: HostSlice<'features'>,
  user: User,
  proved: ProvedAddress | null
): Promise<boolean> {
  // The proof must be of the account's own address: a linked identity may assert another.
  if (!proved || proved.address.toLowerCase() !== user.email.toLowerCase()) return false
  if (user.blockedAt) return false
  try {
    for (const unit of host.units) {
      const slot = unit.addressJoining
      if (!slot) continue
      // Again if another sign-in created the organisation while we were creating it.
      for (let attempt = 0; attempt < 3; attempt++) {
        const placement = await slot.place(asAppDatabase(db), {
          email: user.email.toLowerCase(),
          config: cfg,
        })
        if (!placement) break
        if ('join' in placement) {
          return await joinTenant(db, cfg, host, unit.id, placement.join, user, {
            via: 'email_domain',
            provedBy: proved.by,
          })
        }
        // A new organisation is only for someone who has none at all.
        if ((await asDatabaseOwner(db, owner => membershipCount(owner, user.id))) > 0) return false
        try {
          const tenant = await createTenantForUser(db, {
            actor: null,
            name: placement.found.name,
            userId: user.id,
            role: 'owner',
            config: cfg,
            units: host.units,
            contracts: host.contracts,
            inTransaction: async (tx, created) => {
              if (!(await placement.found.claim(asAppDatabase(tx), created.id))) {
                throw new AlreadyClaimed()
              }
            },
          })
          await closePendingRequest(db, user)
          logger.warn(
            { tenantId: tenant.id, userId: user.id },
            'joining by address: created an organisation on a verified sign-in'
          )
          return true
        } catch (err) {
          if (!(err instanceof AlreadyClaimed) && !isUniqueViolation(err)) throw err
        }
      }
    }
  } catch (err) {
    logger.error({ err, userId: user.id }, 'joining by address failed')
  }
  return false
}

// App edit (Echo) from here to `tieNewTenantToAddress`: joining from a unit's page.

/** A role a page may give: an outside party's, held to some paths and given by no invitation or approval. */
function pageMayGive(host: HostSlice<'features'>, role: string): boolean {
  const contract = roleContractsOf(roleMatrixOf(host.units)).definitions[role]
  return !!contract?.confinedTo?.length && !contract.external && !contract.invite
}

/** Where the page at `returnTo` says its people belong: the first unit that knows it. */
async function pageOf(
  db: KitDatabase,
  cfg: CoreConfig,
  host: HostSlice<'features'>,
  asked: { email: string; returnTo: string | null }
) {
  for (const unit of host.units) {
    const placement = await unit.linkJoining?.place(asAppDatabase(db), {
      email: asked.email.toLowerCase(),
      returnTo: asked.returnTo,
      config: cfg,
    })
    if (placement) return { unitId: unit.id, ...placement }
  }
  return null
}

/** Whether this address is in `tenantId`, the organisation being active. */
async function isIn(db: KitDatabase, tenantId: string, email: string): Promise<boolean> {
  const [row] = await asDatabaseOwner(db, owner =>
    owner
      .select({ userId: tenantUsers.userId })
      .from(tenantUsers)
      .innerJoin(users, eq(users.id, tenantUsers.userId))
      .innerJoin(tenants, eq(tenants.id, tenantUsers.tenantId))
      .where(
        and(
          eq(tenantUsers.tenantId, tenantId),
          eq(tenants.status, 'active'),
          sql`lower(${users.email}) = ${email.toLowerCase()}`
        )
      )
      .limit(1)
  )
  return row !== undefined
}

/**
 * Whether a sign-in link asked for from `returnTo` is not to be sent: the page takes nobody new and
 * the address is not in its organisation. The caller answers the same either way.
 */
export async function linkWithheld(
  db: KitDatabase,
  cfg: CoreConfig,
  host: HostSlice<'features'>,
  asked: { email: string; returnTo: string | null }
): Promise<boolean> {
  const page = await pageOf(db, cfg, host, asked)
  if (!page || page.role !== null) return false
  return !(await isIn(db, page.join, asked.email))
}

/**
 * Put `user` in the organisation of the page their emailed link was asked for on, and answer it when
 * they are in it, for the session to open there. `returnTo` is the path kept with the link, never one
 * sent with the click. Someone already in it keeps their role. Safe to repeat.
 */
export async function joinByLinkedPage(
  db: KitDatabase,
  cfg: CoreConfig,
  logger: JoinLogger,
  host: HostSlice<'features'>,
  user: User,
  link: { address: string; returnTo: string | null }
): Promise<string | null> {
  if (link.address.toLowerCase() !== user.email.toLowerCase() || user.blockedAt) return null
  try {
    const page = await pageOf(db, cfg, host, { email: user.email, returnTo: link.returnTo })
    if (!page) return null
    if (page.role !== null) {
      if (!pageMayGive(host, page.role)) throw new Error('joining by page: not a role a page gives')
      await joinTenant(
        db,
        cfg,
        host,
        page.unitId,
        page.join,
        user,
        { via: 'page', provedBy: 'magic_link' },
        page.role as (typeof tenantUsers.$inferInsert)['role']
      )
    }
    return (await isIn(db, page.join, user.email)) ? page.join : null
  } catch (err) {
    logger.error({ err, userId: user.id }, 'joining by page failed')
  }
  return null
}

/**
 * After an approval created `tenantId` for `userId`: each unit may tie it to the address. The
 * approval stands whatever happens here, so a fault is logged.
 */
export async function tieNewTenantToAddress(
  db: KitDatabase,
  units: readonly CoreUnit[],
  logger: JoinLogger,
  approval: { tenantId: string; userId: string; email: string }
): Promise<void> {
  const { tenantId, userId, email } = approval
  for (const unit of units) {
    const slot = unit.addressJoining
    if (!slot) continue
    try {
      const [user] = await db
        .select({ email: users.email, verifiedAt: users.emailVerifiedAt })
        .from(users)
        .where(eq(users.id, userId))
      const proved =
        !!user?.verifiedAt && user.email.toLowerCase() === email.trim().toLowerCase()
      await slot.approvedIntoNewTenant(asAppDatabase(db), { tenantId, email, proved, logger })
    } catch (err) {
      logger.error({ err, tenantId, plugin: unit.id }, 'joining by address: tying failed')
    }
  }
}
