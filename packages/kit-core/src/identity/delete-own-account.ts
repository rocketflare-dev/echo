/**
 * App edit (Echo). A person deleting their own account, or a platform admin deleting it for them
 * (`deleteUserAs` in `../admin/admin-console.ts`, for somebody who asked by email): what would happen, the
 * request, and the steps of the job that finishes it (`apps/web/src/messaging/server/delete-account/`).
 *
 * The request blocks the account, ends its sessions and queues the job, in one transaction: the block's
 * source (`internal/being-deleted.ts`) is the record that a deletion is under way, and what a sweep finds
 * again. The queue is asked last, so a refusal there undoes the rest.
 *
 * The job may stop anywhere and run again, so each step looks at what is there now. A workspace is deleted
 * only when nobody else belongs to it, asked again with its row locked. "Belongs" is any membership but a
 * platform admin's visit (`support`) and that of somebody also deleting their account: a person outside
 * the organisation counts, and somebody only invited does not.
 *
 * `eraseAccount` follows `internal/former-external.ts`, whose header says why the row is locked first.
 */
import { ERROR_CODES } from '@rocketflare/kit-contracts/errors'
import type { JobInput } from '@rocketflare/kit-contracts/registry/jobs'
import type { RegisteredBindings } from '@rocketflare/kit-contracts/registry/registry'
import { and, asc, eq, inArray, isNotNull, isNull, lt, ne, not, or, sql } from 'drizzle-orm'
import { recordActivityAs } from '../activity/activity'
import { blankAddress } from '../activity/internal/activity-writer'
import type { CoreConfig } from '../config'
import { type KitDatabase, ownerDatabase } from '../db/client'
import { emailOutbox } from '../email/tables/email-outbox'
import { deleteStoredFile, purgeTenantObjects } from '../files/internal/storage'
import { files } from '../files/internal/tables/files'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, ServiceUnavailableError } from '../http/errors'
import type { AuthContext } from '../http/types'
import { enqueueJob } from '../jobs/internal/producer'
import { notifications } from '../notifications/tables/notifications'
import type { Logger } from '../observability/logger'
import { aiSpans } from '../observability/tables/ai-spans'
import { departuresOf } from '../org/departures'
import { endMembership } from '../org/end-membership'
import { tenantUsers } from '../org/internal/tables/tenant-users'
import { teamInvitations } from '../org/tables/team-invitations'
import { tenants } from '../org/tables/tenants'
import { deleteTenant } from '../org/tenants'
import { roleMatrixIfAny } from '../permissions/internal/abilities'
import type { Actor } from '../permissions/internal/actor'
import { staffRoles } from '../permissions/roles'
import type { Platform } from '../platform/types'
import { closeUserSockets, nudge, type Realtime, realtimeEvent } from '../realtime/internal/realtime'
import { runBeforeMembershipEndedHooks, runMembershipEndedHooks } from '../units/unit-hooks'
import { type CoreUnit, KIT_UNIT_IDS } from '../units/units'
import { DepartureKeyUnreadable, recordErasedDeparture } from './erased-departures'
import {
  beingDeleted,
  DELETING,
  DELETING_WITH_MESSAGES,
  isBeingDeleted,
} from './internal/being-deleted'
import { withLogged } from './internal/former-external'
import { type CookieJar, clearSessionCookie } from './sessions/cookies'
import { deleteUserSessions } from './sessions/internal/sessions'
import { accessRequests } from './tables/access-requests'
import { apiKeys } from './tables/api-keys'
import { magicLinkTokens } from './tables/magic-link-tokens'
import { users } from './tables/users'

interface Workspace {
  id: string
  name: string
}

export interface OwnDeletion {
  refused: 'platform_admin' | 'hand_over_first' | null
  handOver: Workspace[]
  alone: Workspace[]
  leaves: Workspace[]
}

/** Long enough for the request to commit before its job looks. */
const JOB_DELAY_SECONDS = 5

const notBeingDeleted = () => or(isNull(users.blockedSource), not(beingDeleted()))

/** Whoever else belongs to these workspaces, longest-standing first. */
function othersIn(db: KitDatabase, tenantIds: string[], userId: string) {
  return db
    .select({
      tenantId: tenantUsers.tenantId,
      userId: tenantUsers.userId,
      role: tenantUsers.role,
      blockedAt: users.blockedAt,
    })
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .where(
      and(
        inArray(tenantUsers.tenantId, tenantIds),
        ne(tenantUsers.userId, userId),
        ne(tenantUsers.role, 'support'),
        notBeingDeleted()
      )
    )
    .orderBy(asc(tenantUsers.joinedAt), asc(tenantUsers.userId))
}

type Other = Awaited<ReturnType<typeof othersIn>>[number]
/** A blocked owner cannot look after anything. */
const isWorkingOwner = (other: Other) => other.role === 'owner' && !other.blockedAt

async function weigh(
  db: KitDatabase,
  config: CoreConfig,
  user: { id: string; isGlobalAdmin: boolean }
): Promise<OwnDeletion> {
  const mine = await db
    .select({ id: tenants.id, name: tenants.name, role: tenantUsers.role })
    .from(tenantUsers)
    .innerJoin(tenants, eq(tenants.id, tenantUsers.tenantId))
    .where(eq(tenantUsers.userId, user.id))
    .orderBy(asc(tenants.name), asc(tenants.id))
  const others = mine.length
    ? await othersIn(
        db,
        mine.map(tenant => tenant.id),
        user.id
      )
    : []
  const answer: OwnDeletion = { refused: null, handOver: [], alone: [], leaves: [] }
  for (const { id, name, role } of mine) {
    const here = others.filter(other => other.tenantId === id)
    const alone = role !== 'support' && here.length === 0
    // The one organisation of a single-tenant deployment is the deployment: never deleted with a person.
    const stays = config.TENANCY_MODE === 'single'
    const needsOwner = role === 'owner' && !here.some(isWorkingOwner)
    const list = alone && !stays ? 'alone' : needsOwner ? 'handOver' : 'leaves'
    answer[list].push({ id, name })
  }
  if (user.isGlobalAdmin) answer.refused = 'platform_admin'
  else if (answer.handOver.length) answer.refused = 'hand_over_first'
  return answer
}

/** A program's credential must not end the person's account, nor read what they belong to. */
function assertOwnSession(auth: AuthContext): void {
  if (auth.actor?.via !== 'session')
    throw new ForbiddenError('Sign in to do this', 'session_required')
}

/** What deleting the caller's account would do. */
export async function previewOwnDeletion(
  { db, config, auth }: { db: KitDatabase; config: CoreConfig; auth: AuthContext }
): Promise<OwnDeletion> {
  assertOwnSession(auth)
  return weigh(ownerDatabase(db), config, auth.user)
}

interface StartDeletionDeps {
  db: KitDatabase
  config: CoreConfig
  units: readonly CoreUnit[]
  platform: Pick<Platform, 'jobs'>
  realtime: Realtime
  logger: Pick<Logger, 'info'>
}

/** Start it: from the commit on nobody signs in as them, and `job` does the rest. */
export async function requestOwnDeletion(
  deps: StartDeletionDeps & { auth: AuthContext },
  jar: CookieJar,
  input: { deleteMessages: boolean; job: JobInput }
): Promise<void> {
  assertOwnSession(deps.auth)
  await startDeletion(deps, deps.auth.user.id, input, user => {
    if (user.blockedAt) throw new ForbiddenError('This account is closed')
  })
  clearSessionCookie(jar)
}

/** What deleting somebody's account would do. Asserts nothing: `admin-console.ts` does. */
export async function previewDeletionOf(
  { db, config }: { db: KitDatabase; config: CoreConfig },
  userId: string
): Promise<OwnDeletion> {
  const owner = ownerDatabase(db)
  const [user] = await owner.select().from(users).where(eq(users.id, userId))
  if (!user) throw new NotFoundError('User not found')
  return weigh(owner, config, user)
}

/**
 * Start it for somebody else, blocked or not. `email` is what the admin typed, and must be the account's
 * own. Asserts nothing: `admin-console.ts` does.
 */
export async function requestDeletionOf(
  deps: StartDeletionDeps,
  userId: string,
  input: { email: string; deleteMessages: boolean; job: JobInput; byUserId: string }
): Promise<void> {
  await startDeletion(deps, userId, input, user => {
    if (isBeingDeleted(user))
      throw new ConflictError('This account is being deleted already', 'account_deleting')
    if (user.email.toLowerCase() !== input.email.trim().toLowerCase())
      throw new BadRequestError("That is not this person's email address", 'email_mismatch')
  })
}

async function startDeletion(
  deps: StartDeletionDeps,
  userId: string,
  input: { deleteMessages: boolean; job: JobInput; byUserId?: string },
  check: (user: typeof users.$inferSelect) => void
): Promise<void> {
  const { config, units, realtime } = deps
  const tenantIds = await ownerDatabase(deps.db).transaction(async tx => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update')
    if (!user) throw new NotFoundError('User not found')
    check(user)
    // Two owners leaving at once take turns here, and the second sees the first gone.
    const mine = await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(
        inArray(
          tenants.id,
          tx
            .select({ id: tenantUsers.tenantId })
            .from(tenantUsers)
            .where(eq(tenantUsers.userId, userId))
        )
      )
      .orderBy(asc(tenants.id))
      .for('no key update')
    const { refused, handOver } = await weigh(tx, config, user)
    if (refused === 'platform_admin')
      throw new ForbiddenError('A platform admin cannot delete their account', 'platform_admin')
    if (refused)
      throw new ConflictError('Give these workspaces another owner first', 'hand_over_first', {
        handOver,
      })
    const now = new Date()
    await tx
      .update(users)
      .set({
        blockedAt: now,
        blockedSource: input.deleteMessages ? DELETING_WITH_MESSAGES : DELETING,
        updatedAt: now,
      })
      .where(eq(users.id, userId))
    await tx
      .update(apiKeys)
      .set({ revokedAt: now })
      .where(and(eq(apiKeys.createdByUserId, userId), isNull(apiKeys.revokedAt)))
    // Connected AI clients end now. Connected services wait for the job, which tells each vendor first:
    // this hook of theirs would delete the credential it needs for that.
    await runMembershipEndedHooks(
      tx,
      units.filter(unit => unit.id !== KIT_UNIT_IDS.integrations),
      { userId, reason: 'blocked' }
    )
    await deleteUserSessions(tx, userId)
    await tx.delete(magicLinkTokens).where(sameAddress(magicLinkTokens.email, user.email))
    // Last: whatever the queue refuses undoes everything above.
    await enqueueJob(deps.platform.jobs, input.job, { delaySeconds: JOB_DELAY_SECONDS })
    return mine.map(tenant => tenant.id)
  })
  closeUserSockets(realtime, tenantIds, userId)
  deps.logger.info({ userId, byUserId: input.byUserId }, 'account deletion: started')
}

const sameAddress = (column: Parameters<typeof eq>[0], email: string) =>
  sql`lower(${column}) = lower(${email})`

// ---- The job's steps, on the owner's handle ------------------------------------------------------

/** What the job's steps need; `jobCtx` has it all but `realtime`. */
export interface DeletionDeps {
  db: KitDatabase
  config: CoreConfig
  logger: Logger
  platform: Platform
  units: readonly CoreUnit[]
  env: RegisteredBindings
  actor: Actor
  realtime: Realtime
}

/** The account, while its deletion is under way; `null`: it is finished, or was never asked for. */
export async function findDeletion(
  db: KitDatabase,
  userId: string
): Promise<{ deleteMessages: boolean } | null> {
  const [user] = await ownerDatabase(db)
    .select({ blockedSource: users.blockedSource })
    .from(users)
    .where(eq(users.id, userId))
  if (!user || !isBeingDeleted(user)) return null
  return { deleteMessages: user.blockedSource === DELETING_WITH_MESSAGES }
}

/** Deletions asked for before `before` and not finished, oldest first. */
export async function unfinishedDeletions(
  db: KitDatabase,
  before: Date,
  limit: number
): Promise<{ userId: string; deleteMessages: boolean }[]> {
  const rows = await ownerDatabase(db)
    .select({ userId: users.id, blockedSource: users.blockedSource })
    .from(users)
    .where(and(beingDeleted(), lt(users.blockedAt, before)))
    .orderBy(asc(users.blockedAt))
    .limit(limit)
  return rows.map(({ userId, blockedSource }) => ({
    userId,
    deleteMessages: blockedSource === DELETING_WITH_MESSAGES,
  }))
}

/** Every workspace the person is in, or was in. */
export async function workspacesEverOf(db: KitDatabase, userId: string): Promise<string[]> {
  const owner = ownerDatabase(db)
  const [now, left] = await Promise.all([
    owner
      .select({ id: tenantUsers.tenantId })
      .from(tenantUsers)
      .where(eq(tenantUsers.userId, userId)),
    departuresOf(owner, userId),
  ])
  return [...new Set([...now.map(row => row.id), ...left.map(row => row.tenantId)])]
}

/**
 * Who takes on what the person leaves in a workspace: its longest-standing other owner, else admin, else
 * anybody of its staff, else anybody. `null`: nobody is left.
 */
export async function heirIn(
  deps: Pick<DeletionDeps, 'db' | 'units'>,
  tenantId: string,
  userId: string
): Promise<{ userId: string; role: string; staff: boolean } | null> {
  const matrix = roleMatrixIfAny(deps.units)
  const staffed: string[] = matrix ? staffRoles(matrix) : ['owner', 'admin', 'member']
  const places = ['owner', 'admin']
  const rank = ({ role, blockedAt }: Other) => {
    const place = places.includes(role) ? places.indexOf(role) : staffed.includes(role) ? 2 : 3
    return blockedAt ? place + 4 : place
  }
  // Longest-standing first already, which the sort keeps.
  const others = await othersIn(ownerDatabase(deps.db), [tenantId], userId)
  const [heir] = others.sort((a, b) => rank(a) - rank(b))
  if (!heir) return null
  return { userId: heir.userId, role: heir.role, staff: staffed.includes(heir.role) }
}

/** Whether nobody but the person belongs to the workspace, so it goes with them. */
export async function isAloneIn(
  { db, config }: Pick<DeletionDeps, 'db' | 'config'>,
  tenantId: string,
  userId: string
): Promise<boolean> {
  if (config.TENANCY_MODE === 'single') return false
  const owner = ownerDatabase(db)
  const [mine] = await owner
    .select({ role: tenantUsers.role })
    .from(tenantUsers)
    .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, userId)))
  if (!mine || mine.role === 'support') return false
  return (await othersIn(owner, [tenantId], userId)).length === 0
}

/**
 * Delete a workspace the person is alone in. False when somebody joined first, or it is gone: look again.
 */
export async function deleteOwnWorkspace(
  deps: DeletionDeps,
  tenantId: string,
  userId: string
): Promise<boolean> {
  const { config, logger, platform, units, env, realtime } = deps
  const db = ownerDatabase(deps.db)
  // While the credentials are there to revoke: the workspace's deletion tells no vendor.
  await runBeforeMembershipEndedHooks(
    db,
    { userId, tenantId, reason: 'member_removed', actorUserId: userId },
    { after: { platform, config, logger }, units }
  )
  try {
    await deleteTenant(db, tenantId, {
      jobs: platform.jobs,
      realtime,
      units,
      env,
      logger,
      onlyIf: tx => isAloneIn({ db: tx, config }, tenantId, userId),
    })
  } catch (err) {
    if (err instanceof NotFoundError) return false
    if (err instanceof ConflictError && err.code === 'tenant_in_use') return false
    const [still] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
    if (still || !platform.storage) throw err
    // Deleted, and its purge could not be queued: nothing would find its stored files again.
    logger.warn({ tenantId, userId }, 'account deletion: purging a workspace here, not in its job')
    await purgeTenantObjects(platform.storage, tenantId)
  }
  logger.info({ tenantId, userId }, 'account deletion: workspace deleted')
  return true
}

/**
 * End the person's membership of a workspace others belong to. The request refused to leave it without an
 * owner; if its other owner went since, the longest-standing of those left becomes one.
 */
export async function leaveWorkspace(
  deps: DeletionDeps,
  tenantId: string,
  userId: string
): Promise<void> {
  const { config, logger, platform, units, actor, realtime } = deps
  const db = ownerDatabase(deps.db)
  const promoted = await db.transaction(async tx => {
    await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .for('no key update')
    const [mine] = await tx
      .select({ role: tenantUsers.role })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, userId)))
    if (mine?.role !== 'owner') return null
    const heir = await heirIn({ db: tx, units }, tenantId, userId)
    if (!heir?.staff || heir.role === 'owner') return null
    await tx
      .update(tenantUsers)
      .set({ role: 'owner' })
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, heir.userId)))
    await recordActivityAs(
      tx,
      {
        tenantId,
        userId: null,
        type: 'member.role_changed',
        subjectType: 'TenantMember',
        subjectId: heir.userId,
        metadata: { from: heir.role, to: 'owner' },
      },
      actor
    )
    return heir.userId
  })
  if (promoted) {
    logger.warn({ tenantId, userId, promoted }, 'account deletion: the workspace had no other owner')
    nudge(realtime, realtimeEvent('member.changed', tenantId, { id: promoted }))
  }
  const [mine] = await db
    .select({ role: tenantUsers.role })
    .from(tenantUsers)
    .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, userId)))
  if (!mine) return
  await endMembership(db, {
    tenantId,
    userId,
    role: mine.role,
    actorUserId: userId,
    actor,
    runsAs: undefined,
    units,
    after: { platform, config, logger },
    realtime,
  })
}

/**
 * The end: the row, and what is keyed by their address or names them where no foreign key would tell.
 * `again`: a membership, a file or something of a unit's (`stillThere`) is back, so the steps before this
 * must run once more. A table that refuses to lose the person throws, and the job is tried again.
 */
export async function eraseAccount(
  deps: Pick<DeletionDeps, 'db' | 'config' | 'logger'>,
  userId: string,
  stillThere: (tx: KitDatabase) => Promise<boolean>
): Promise<'erased' | 'again' | 'gone'> {
  const { config, logger } = deps
  const outcome = await ownerDatabase(deps.db).transaction(async tx => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update')
    if (!user || !isBeingDeleted(user)) return 'gone' as const
    const [member] = await tx
      .select({ id: tenantUsers.tenantId })
      .from(tenantUsers)
      .where(eq(tenantUsers.userId, userId))
      .limit(1)
    const [file] = await tx
      .select({ id: files.id })
      .from(files)
      .where(eq(files.ownerUserId, userId))
      .limit(1)
    if (member || file || (await stillThere(tx))) return 'again' as const

    const { email } = user
    const departures = await withLogged(tx, userId, await departuresOf(tx, userId))
    try {
      if (!config.OAUTH_ENCRYPTION_KEY) throw new DepartureKeyUnreadable('no key')
      for (const departure of departures)
        await recordErasedDeparture(tx, config, { ...departure, email })
    } catch (err) {
      if (!(err instanceof DepartureKeyUnreadable)) throw err
      // The person asked for this, so it is not held up: without the record a workspace that lets their
      // address in would let it in again.
      logger.warn({ userId }, 'account deletion: departures not kept, the key cannot be read')
    }
    const invited = await tx
      .delete(teamInvitations)
      .where(sameAddress(teamInvitations.email, email))
      .returning({ tenantId: teamInvitations.tenantId })
    const tenantIds = [
      ...new Set([...departures, ...invited].map(({ tenantId }) => tenantId)),
    ].filter(id => id !== null)
    if (tenantIds.length) {
      await blankAddress(tx, { tenantIds, email })
      // What other people were told about them: "… accepted your invitation".
      await tx.delete(notifications).where(
        and(
          inArray(notifications.tenantId, tenantIds),
          or(
            sql`${notifications.data} ->> 'userId' = ${userId}`,
            sql`strpos(lower(concat_ws(' ', ${notifications.title}, ${notifications.body}, ${notifications.data}::text)), lower(${email})) > 0`
          )
        )
      )
      await tx
        .delete(aiSpans)
        .where(and(inArray(aiSpans.tenantId, tenantIds), eq(aiSpans.userId, userId)))
    }
    await tx
      .delete(accessRequests)
      .where(or(eq(accessRequests.userId, userId), sameAddress(accessRequests.email, email)))
    await tx.delete(magicLinkTokens).where(sameAddress(magicLinkTokens.email, email))
    await tx
      .delete(emailOutbox)
      .where(and(isNotNull(emailOutbox.recipient), sameAddress(emailOutbox.recipient, email)))
    await tx.delete(users).where(eq(users.id, userId))
    return 'erased' as const
  })
  if (outcome === 'erased') logger.info({ userId }, 'account deletion: finished')
  return outcome
}

/**
 * Every profile picture the person uploaded, the replaced ones too and in every workspace: what removing
 * the picture deletes (`PATCH /api/me` with `avatarUrl: null`).
 */
export async function deleteOwnAvatars(
  { db, platform }: { db: KitDatabase; platform: Pick<Platform, 'storage'> },
  userId: string
): Promise<void> {
  const owner = ownerDatabase(db)
  const places = await workspacesEverOf(db, userId)
  if (!places.length) return
  const mine = await owner
    .select({ id: files.id, key: files.key })
    .from(files)
    .where(
      and(
        inArray(files.tenantId, places),
        eq(files.ownerUserId, userId),
        eq(files.scope, 'avatars')
      )
    )
  if (mine.length && !platform.storage)
    throw new ServiceUnavailableError('File storage is not configured', 'storage_not_configured')
  for (const row of mine) await deleteStoredFile(owner, platform.storage, row)
}
