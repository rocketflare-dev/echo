/**
 * Inviting guests to a private channel, and the invitations still waiting (`@rocketflare/shared/guests`).
 * The invitation itself is the kit's; `messaging_guest_invitations` says which channels it is for.
 */
import { ApiError } from '@rocketflare/kit-sdk/errors'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { memberInvitations } from '@rocketflare/kit-sdk/identity'
import { teamInvitations, tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { COMMUNITY_HAS_A_PAGE } from '@rocketflare/shared/community/index'
import {
  GUEST_ROLE,
  GUESTS_IN_PRIVATE_CHANNELS,
  type GuestInvitation,
  type GuestInvited,
  type InviteGuest,
} from '@rocketflare/shared/guests/index'
import { and, count, desc, eq, gt, isNull, sql } from 'drizzle-orm'
import { type MessagingChannelRow, messagingGuestInvitations } from '../../db/schema'
import { readableChannel } from '../access'
import { bringIn } from '../channels/service'
import { nudgeGuests } from '../nudges'
import { type Db, workspaceRole } from '../store'
import { refuseGuest } from './rules'

const i = teamInvitations
const g = messagingGuestInvitations

/** Not accepted, withdrawn or expired. */
const open = (tenantId: string) =>
  and(
    eq(i.tenantId, tenantId),
    eq(i.role, GUEST_ROLE),
    isNull(i.acceptedAt),
    isNull(i.revokedAt),
    gt(i.expiresAt, new Date())
  )

const ofChannel = (tenantId: string, channelId: string) =>
  and(eq(g.tenantId, tenantId), eq(g.channelId, channelId))

/** The private channel the caller is in: nobody else invites to it, sees who is waiting or changes that. */
async function ownPrivateChannel(ctx: RequestCtx, channelId: string): Promise<MessagingChannelRow> {
  refuseGuest(ctx, 'Guests cannot invite people')
  const { channel } = await readableChannel(ctx, channelId)
  if (channel.isCommunity)
    ctx.conflict('People from outside join this channel from its page', COMMUNITY_HAS_A_PAGE)
  if (channel.kind !== 'private')
    ctx.forbidden('Guests can only be invited to a private channel', GUESTS_IN_PRIVATE_CHANNELS)
  return channel
}

const runsWorkspace = async (ctx: RequestCtx) =>
  ['owner', 'admin'].includes((await workspaceRole(ctx.db, ctx)) ?? '')

export async function listGuestInvitations(
  ctx: RequestCtx,
  channelId: string
): Promise<GuestInvitation[]> {
  const channel = await ownPrivateChannel(ctx, channelId)
  const [runs, found] = await Promise.all([
    runsWorkspace(ctx),
    ctx.db
      .select({
        id: i.id,
        email: i.email,
        invitedByUserId: g.invitedByUserId,
        invitedByName: users.name,
        expiresAt: i.expiresAt,
      })
      .from(g)
      .innerJoin(i, and(eq(i.id, g.invitationId), eq(i.tenantId, g.tenantId)))
      .leftJoin(users, eq(users.id, g.invitedByUserId))
      .where(and(ofChannel(ctx.tenantId, channel.id), open(ctx.tenantId)))
      .orderBy(desc(g.createdAt), desc(i.id)),
  ])
  return found.map(({ invitedByUserId, ...one }) => ({
    ...one,
    canManage: runs || invitedByUserId === ctx.userId,
  }))
}

async function guestAt(ctx: RequestCtx, email: string): Promise<string | undefined> {
  const [found] = await ctx.db
    .select({ userId: tenantUsers.userId })
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        eq(tenantUsers.role, GUEST_ROLE),
        sql`lower(${users.email}) = ${email}`
      )
    )
    .limit(1)
  return found?.userId
}

async function waitingFor(ctx: RequestCtx, email: string): Promise<string | undefined> {
  const [found] = await ctx.db
    .select({ id: i.id })
    .from(i)
    .where(and(open(ctx.tenantId), sql`lower(${i.email}) = ${email}`))
    .limit(1)
  return found?.id
}

/** Held until the transaction ends, so an accept waits for it. False when it is no longer open. */
async function lockOpen(tx: Db, tenantId: string, invitationId: string): Promise<boolean> {
  const [found] = await tx
    .select({ id: i.id })
    .from(i)
    .where(and(open(tenantId), eq(i.id, invitationId)))
    .for('update')
  return Boolean(found)
}

const keepFor = (ctx: RequestCtx, channel: MessagingChannelRow) => (tx: Db, invitationId: string) =>
  tx
    .insert(g)
    .values({
      tenantId: ctx.tenantId,
      invitationId,
      channelId: channel.id,
      invitedByUserId: ctx.userId,
    })
    .onConflictDoNothing()
    .then(() => {})

export async function inviteGuest(
  ctx: RequestCtx,
  channelId: string,
  { email }: InviteGuest
): Promise<GuestInvited> {
  const channel = await ownPrivateChannel(ctx, channelId)
  const keep = keepFor(ctx, channel)
  // A second go when what was found has changed by the time it is written: accepted, or sent by another.
  for (const last of [false, true]) {
    const guest = await guestAt(ctx, email)
    if (guest) {
      await bringIn(ctx, channel, [guest])
      return { outcome: 'added' }
    }
    const waiting = await waitingFor(ctx, email)
    if (waiting) {
      // One email already on its way: this channel joins it.
      const added = await ctx.db.transaction(async tx => {
        if (!(await lockOpen(tx, ctx.tenantId, waiting))) return false
        await keep(tx, waiting)
        return true
      })
      if (!added) continue
    } else {
      try {
        await memberInvitations(ctx).invite({ email, role: GUEST_ROLE, keep })
      } catch (err) {
        if (!last && err instanceof ApiError && err.code === 'already_invited') continue
        throw err
      }
    }
    await nudgeGuests(ctx, channel)
    return { outcome: 'invited' }
  }
  ctx.conflict('This invitation has just changed. Try again', 'already_invited')
}

/**
 * An invitation waiting for this channel, for its sender or whoever runs the workspace. Another channel's,
 * another workspace's and one no longer open are the same 404.
 */
async function manageable(ctx: RequestCtx, channelId: string, invitationId: string) {
  const channel = await ownPrivateChannel(ctx, channelId)
  const [found] = await ctx.db
    .select({ invitedByUserId: g.invitedByUserId })
    .from(g)
    .innerJoin(i, and(eq(i.id, g.invitationId), eq(i.tenantId, g.tenantId)))
    .where(
      and(ofChannel(ctx.tenantId, channel.id), eq(g.invitationId, invitationId), open(ctx.tenantId))
    )
    .limit(1)
  if (!found) ctx.notFound('Invitation not found')
  if (found.invitedByUserId !== ctx.userId && !(await runsWorkspace(ctx)))
    ctx.forbidden('Only who sent this invitation, or an owner or admin, can change it')
  return channel
}

export async function resendGuestInvitation(
  ctx: RequestCtx,
  channelId: string,
  invitationId: string
): Promise<void> {
  await manageable(ctx, channelId, invitationId)
  await memberInvitations(ctx).resend(invitationId)
}

/** For this channel: the invitation itself goes only when it is for no other. */
export async function withdrawGuestInvitation(
  ctx: RequestCtx,
  channelId: string,
  invitationId: string
): Promise<void> {
  const channel = await manageable(ctx, channelId, invitationId)
  await ctx.db.transaction(async tx => {
    // So no other channel joins it between the count and the withdrawal.
    if (!(await lockOpen(tx, ctx.tenantId, invitationId))) ctx.notFound('Invitation not found')
    await tx
      .delete(g)
      .where(and(ofChannel(ctx.tenantId, channel.id), eq(g.invitationId, invitationId)))
    const [left] = await tx
      .select({ channels: count() })
      .from(g)
      .where(and(eq(g.tenantId, ctx.tenantId), eq(g.invitationId, invitationId)))
    if (!left?.channels) await memberInvitations({ ...ctx, db: tx }).revoke(invitationId)
  })
  await nudgeGuests(ctx, channel)
}
