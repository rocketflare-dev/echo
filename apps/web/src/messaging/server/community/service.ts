/**
 * A community channel's settings and its guests (`@rocketflare/shared/community`). Joining is `enter.ts`,
 * removing `remove.ts`.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  type AllowFiles,
  COMMUNITY_MAX_PEOPLE,
  COMMUNITY_OWNERS_AND_ADMINS,
  type CommunityPeople,
  type CommunitySettings,
  type UpdateCommunity,
} from '@rocketflare/shared/community/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { joiningPagePath } from '@rocketflare/shared/joining-page/index'
import { and, asc, count, desc, eq, notExists, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import {
  type MessagingChannelRow,
  messagingChannelBars,
  messagingChannelMembers,
  messagingChannels,
} from '../../db/schema'
import { joinedChannel, readableChannel, requireOwnerOrAdmin } from '../access'
import { refuseGuest } from '../guests/rules'
import { nudgeMembership } from '../nudges'
import { workspaceRole } from '../store'

const GUESTS_SEE_NOTHING = 'Guests cannot see or change this'

function requireCommunity(ctx: RequestCtx, channel: MessagingChannelRow): MessagingChannelRow {
  if (!channel.isCommunity) ctx.notFound('Channel not found')
  return channel
}

async function settingsOf(
  ctx: RequestCtx,
  channel: MessagingChannelRow
): Promise<CommunitySettings> {
  const m = messagingChannelMembers
  const [[people], role] = await Promise.all([
    ctx.db
      .select({ total: count() })
      .from(m)
      .where(and(eq(m.tenantId, ctx.tenantId), eq(m.channelId, channel.id))),
    workspaceRole(ctx.db, ctx),
  ])
  const slug = channel.communitySlug ?? ''
  return {
    slug,
    pageUrl: new URL(joiningPagePath(slug), ctx.config.APP_URL).toString(),
    about: channel.communityAbout,
    open: channel.communityOpen,
    people: people?.total ?? 0,
    maxPeople: COMMUNITY_MAX_PEOPLE,
    canEdit: role === 'owner' || role === 'admin',
  }
}

export async function getCommunity(ctx: RequestCtx): Promise<CommunitySettings> {
  refuseGuest(ctx, GUESTS_SEE_NOTHING)
  const { channel } = await readableChannel(ctx, ctx.uuid('id'))
  return settingsOf(ctx, requireCommunity(ctx, channel))
}

export async function updateCommunity(
  ctx: RequestCtx,
  { about, open }: UpdateCommunity
): Promise<CommunitySettings> {
  await requireOwnerOrAdmin(
    ctx,
    'Only owners and admins change a community channel',
    COMMUNITY_OWNERS_AND_ADMINS
  )
  const { channel } = await readableChannel(ctx, ctx.uuid('id'))
  requireCommunity(ctx, channel)
  const [saved] = await ctx.db
    .update(messagingChannels)
    .set({ communityAbout: about, communityOpen: open })
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channel.id)))
    .returning()
  if (!saved) ctx.notFound('Channel not found')
  await nudgeMembership(ctx, saved)
  return settingsOf(ctx, saved)
}

/** For what a member in it does about its guests. */
async function ownCommunity(ctx: RequestCtx): Promise<MessagingChannelRow> {
  refuseGuest(ctx, GUESTS_SEE_NOTHING)
  const { channel } = await joinedChannel(ctx, ctx.uuid('id'))
  return requireCommunity(ctx, channel)
}

export async function listCommunityPeople(ctx: RequestCtx): Promise<CommunityPeople> {
  const channel = await ownCommunity(ctx)
  const m = messagingChannelMembers
  const b = messagingChannelBars
  const remover = alias(users, 'remover')
  const [allowed, removed] = await Promise.all([
    ctx.db
      .select({ userId: m.userId })
      .from(m)
      .innerJoin(
        tenantUsers,
        and(
          eq(tenantUsers.tenantId, m.tenantId),
          eq(tenantUsers.userId, m.userId),
          eq(tenantUsers.role, GUEST_ROLE)
        )
      )
      .where(and(eq(m.tenantId, ctx.tenantId), eq(m.channelId, channel.id), eq(m.mayUpload, true)))
      .orderBy(asc(m.userId)),
    ctx.db
      .select({
        userId: b.userId,
        name: users.name,
        removedByName: remover.name,
        removedAt: b.createdAt,
      })
      .from(b)
      .innerJoin(users, eq(users.id, b.userId))
      .leftJoin(remover, eq(remover.id, b.removedByUserId))
      .where(
        and(
          eq(b.tenantId, ctx.tenantId),
          eq(b.channelId, channel.id),
          // Back in since, as a member of the workspace.
          notExists(
            ctx.db
              .select({ one: sql`1` })
              .from(m)
              .where(
                and(
                  eq(m.tenantId, b.tenantId),
                  eq(m.channelId, b.channelId),
                  eq(m.userId, b.userId)
                )
              )
          )
        )
      )
      .orderBy(desc(b.createdAt), asc(b.userId)),
  ])
  return { filesAllowed: allowed.map(row => row.userId), removed }
}

export async function allowFiles(ctx: RequestCtx, { allowed }: AllowFiles): Promise<void> {
  const channel = await ownCommunity(ctx)
  const userId = ctx.uuid('userId')
  const m = messagingChannelMembers
  const changed = await ctx.db
    .update(m)
    .set({ mayUpload: allowed })
    .where(
      and(
        eq(m.tenantId, ctx.tenantId),
        eq(m.channelId, channel.id),
        eq(m.userId, userId),
        sql`exists (select 1 from tenant_users g where g.tenant_id = ${ctx.tenantId}::uuid
          and g.user_id = ${userId}::uuid and g.role = ${GUEST_ROLE})`
      )
    )
    .returning({ userId: m.userId })
  if (!changed.length) ctx.notFound('Not a guest of this channel')
  await nudgeMembership(ctx, channel)
}

/** They may join again, from the page. Nobody is added. */
export async function letBackIn(ctx: RequestCtx): Promise<void> {
  const channel = await ownCommunity(ctx)
  const b = messagingChannelBars
  const gone = await ctx.db
    .delete(b)
    .where(
      and(
        eq(b.tenantId, ctx.tenantId),
        eq(b.channelId, channel.id),
        eq(b.userId, ctx.uuid('userId'))
      )
    )
    .returning({ userId: b.userId })
  if (!gone.length) ctx.notFound('Not removed from this channel')
  await nudgeMembership(ctx, channel)
}
