/**
 * The one membership check for every channel, public ones included (docs/design/02-shape.md). Every
 * read or write of a channel, its people or its messages starts here.
 *
 * It asks the database who is in what (`requireMemberOfRequest` says when the session has just asked). The caller's role opens nothing, so an owner, an admin or a
 * platform admin gets no exception; it only closes to a guest the public channels they are not in. A platform admin visiting a workspace they do not belong to opens
 * nothing, public channels included: the kit gives them no `tenant_users` row, or one whose role is
 * `support`, which it gives to nobody else.
 */
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { isGuestRole } from '@rocketflare/shared/guests/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import { and, eq, ne } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  type MessagingMemberRow,
  messagingChannelMembers,
  messagingChannels,
  messagingPlacedMembers,
} from '../db/schema'
import { mayRead } from './community/open'
import { workspaceRole } from './store'

/** Someone who belongs to the workspace, as opposed to a visiting platform admin. */
export const belongsToWorkspace = ne(tenantUsers.role, 'support')

export interface ChannelAccess {
  channel: MessagingChannelRow
  /** `null`: a public or community channel the caller reads without having joined. */
  membership: MessagingMemberRow | null
  /** The caller's own in this workspace, as the check read it. */
  role: string
}

/**
 * A check, and what is read beside it to save a wait. Nothing read is given out before the check passes, and its
 * refusal is the answer whatever became of the reading. Only for a reading that is safe to have made for anyone.
 */
export async function checkedBeside<C, R>(check: Promise<C>, reading: Promise<R>): Promise<[C, R]> {
  reading.catch(() => {})
  return [await check, await reading]
}

/** The channel, when the caller may read it; else the 404 an absent one gives. */
export async function readableChannel(ctx: PersonCtx, channelId: string): Promise<ChannelAccess> {
  ctx.guard('read', MESSAGING_CHANNEL_SUBJECT)
  const [row] = await ctx.db
    .select({
      channel: messagingChannels,
      membership: messagingChannelMembers,
      role: tenantUsers.role,
    })
    .from(messagingChannels)
    .innerJoin(
      tenantUsers,
      and(
        eq(tenantUsers.tenantId, messagingChannels.tenantId),
        eq(tenantUsers.userId, ctx.userId),
        belongsToWorkspace
      )
    )
    .leftJoin(
      messagingChannelMembers,
      and(
        eq(messagingChannelMembers.tenantId, messagingChannels.tenantId),
        eq(messagingChannelMembers.channelId, messagingChannels.id),
        eq(messagingChannelMembers.userId, ctx.userId)
      )
    )
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channelId)))
    .limit(1)
  if (!row || !mayRead(row.channel, isGuestRole(row.role), row.membership !== null))
    ctx.notFound('Channel not found')
  return { channel: row.channel, membership: row.membership, role: row.role }
}

/** As `readableChannel`, for what only people in the channel may do: 403 until they join. */
export async function joinedChannel(
  ctx: PersonCtx,
  channelId: string
): Promise<{ channel: MessagingChannelRow; membership: MessagingMemberRow }> {
  const { channel, membership } = await readableChannel(ctx, channelId)
  if (!membership) ctx.forbidden('Join this channel first', 'not_in_channel')
  return { channel, membership }
}

/**
 * 403 for someone with no membership of this workspace: a visiting platform admin. `placed`: they have been
 * put in its starting channels, asked here because every list of channels makes this query anyway.
 */
export async function requireWorkspaceMember(
  ctx: PersonCtx
): Promise<{ placed: boolean; role: string }> {
  ctx.guard('read', MESSAGING_CHANNEL_SUBJECT)
  const [row] = await ctx.db
    .select({ placed: messagingPlacedMembers.userId, role: tenantUsers.role })
    .from(tenantUsers)
    .leftJoin(
      messagingPlacedMembers,
      and(
        eq(messagingPlacedMembers.tenantId, tenantUsers.tenantId),
        eq(messagingPlacedMembers.userId, tenantUsers.userId)
      )
    )
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        eq(tenantUsers.userId, ctx.userId),
        belongsToWorkspace
      )
    )
    .limit(1)
  if (!row) ctx.forbidden('Only members of this workspace can use its channels', 'not_a_member')
  return { placed: row.placed !== null, role: row.role }
}

/**
 * As `requireWorkspaceMember`, with no query: the request's session or API key was resolved a moment ago, by a
 * statement that read this same row. Only for a request that reads: an agent's run outlives the role it
 * began with, which is why this takes no `PersonCtx`, and a write asks the database.
 */
export function requireMemberOfRequest(ctx: RequestCtx): { role: string } {
  ctx.guard('read', MESSAGING_CHANNEL_SUBJECT)
  const { role } = ctx
  if (!role || role === 'support')
    ctx.forbidden('Only members of this workspace can use its channels', 'not_a_member')
  return { role }
}

/** Owners and admins, by the role the database holds: a platform admin has every right and no say here. */
export async function requireOwnerOrAdmin(
  ctx: PersonCtx,
  words: string,
  code = 'owners_and_admins_only'
): Promise<void> {
  ctx.guard('read', MESSAGING_CHANNEL_SUBJECT)
  const role = await workspaceRole(ctx.db, ctx)
  if (role !== 'owner' && role !== 'admin') ctx.forbidden(words, code)
}
