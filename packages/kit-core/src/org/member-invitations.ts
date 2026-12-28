/**
 * App edit (Echo). Invitations that any of the organisation's own people may send, through a unit that
 * offers the role (`AddedRole.membersInvite`). The unit says who may invite where; what holds whatever it
 * says is here: only to such a role, never by somebody who does not count as a member, and within the
 * organisation's sending limits. Accepting asks again whether the sender still may (`issuerMayIssue`).
 */
import type { Invitation, TenantRole } from '@rocketflare/kit-contracts/org/tenants'
import { roleIn } from '@rocketflare/kit-contracts/registry/roles'
import { and, eq, inArray } from 'drizzle-orm'
import { recordActivityAs } from '../activity/activity'
import type { KitDatabase } from '../db/client'
import { ForbiddenError, NotFoundError } from '../http/errors'
import { roleMatrixIfAny } from '../permissions/internal/abilities'
import { roleContractsOf, roleProperties } from '../permissions/roles'
import type { Realtime } from '../realtime/internal/realtime'
import type { CoreUnit } from '../units/units'
import type { InvitationWriteDeps } from './invitation-admin'
import { createInvitation, resendInvitation, revokeInvitation } from './invitations'
import { teamInvitations } from './tables/team-invitations'

export interface MemberInvitationDeps extends InvitationWriteDeps {
  units: readonly CoreUnit[]
  realtime: Realtime
}

/** The roles of this app that members invite to. */
function rolesOffered({ units }: Pick<MemberInvitationDeps, 'units'>): TenantRole[] {
  const contracts = roleContractsOf(roleMatrixIfAny(units))
  return contracts.keys.filter(key => roleIn(contracts, key)?.membersInvite) as TenantRole[]
}

function assertMember({ units, auth }: MemberInvitationDeps): void {
  const matrix = roleMatrixIfAny(units)
  const role = auth.tenantUser?.role
  if (matrix && role && roleProperties(matrix, role).countsAsMember) return
  throw new ForbiddenError('Only members of this organisation can invite people')
}

/** The invitation, when it is one of these: an admin's own to a member's role is not found. */
async function offered(deps: MemberInvitationDeps, id: string): Promise<void> {
  const [row] = await deps.db
    .select({ id: teamInvitations.id })
    .from(teamInvitations)
    .where(
      and(
        eq(teamInvitations.tenantId, deps.tenantId),
        eq(teamInvitations.id, id),
        inArray(teamInvitations.role, rolesOffered(deps))
      )
    )
  if (!row) throw new NotFoundError('Invitation not found')
}

/** The organisation's activity log, as for an admin's own. */
function record(
  { db, tenantId, auth, defer }: MemberInvitationDeps,
  type: 'member.invited' | 'invitation.resent' | 'invitation.revoked',
  id: string,
  metadata?: Record<string, string>
): void {
  defer(() =>
    recordActivityAs(
      db,
      {
        tenantId,
        userId: auth.user.id,
        type,
        subjectType: 'Invitation',
        subjectId: id,
        ...(metadata && { metadata }),
      },
      auth.actor
    )
  )
}

/** `inTransaction`: what the unit keeps of it, saved with it or not at all. */
export async function inviteAsMember(
  deps: MemberInvitationDeps,
  input: {
    email: string
    role: TenantRole
    inTransaction: (tx: KitDatabase, invitationId: string) => Promise<void>
  }
): Promise<Invitation> {
  assertMember(deps)
  const { db, cfg, logger, jobs, tenantId, auth, realtime } = deps
  const { email, role, inTransaction } = input
  if (!rolesOffered(deps).includes(role)) {
    throw new ForbiddenError('Members cannot invite people to this role')
  }
  const { invitation } = await createInvitation(db, cfg, logger, jobs, {
    tenantId,
    email,
    role,
    inviter: auth.user,
    actor: auth,
    realtime,
    inTransaction,
  })
  record(deps, 'member.invited', invitation.id, { email, role })
  return invitation
}

/** The unit has decided that this person may send it again. */
export async function resendAsMember(deps: MemberInvitationDeps, id: string): Promise<void> {
  assertMember(deps)
  await offered(deps, id)
  const { db, cfg, logger, jobs, tenantId, auth } = deps
  await resendInvitation(db, cfg, logger, jobs, { tenantId, id, inviter: auth.user, actor: auth })
  record(deps, 'invitation.resent', id)
}

/** The unit has decided that this person may withdraw it. */
export async function revokeAsMember(deps: MemberInvitationDeps, id: string): Promise<void> {
  assertMember(deps)
  await offered(deps, id)
  await revokeInvitation(deps.db, deps.tenantId, id, deps.realtime)
  record(deps, 'invitation.revoked', id)
}
