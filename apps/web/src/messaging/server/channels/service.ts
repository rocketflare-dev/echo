/**
 * Channels, direct messages and who is in them. Every function takes the request and asserts the
 * caller's right itself; which channel they may open is `../access.ts`'s question. Ids a client
 * sent are lower-cased before they are compared or joined into a `dm_key`: the database reads
 * either case as the same person, so the code here must too.
 */
import { containsPattern } from '@rocketflare/kit-sdk/db'
import { pageWindow, type RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import type {
  AddChannelMembers,
  BrowseChannel,
  BrowseChannelsQuery,
  Channel,
  ChannelMembersResponse,
  CreateChannel,
  PeopleQuery,
  Person,
  StartDirectMessage,
} from '@rocketflare/shared/channels/index'
import {
  MESSAGING_CHANNEL_SUBJECT,
  MESSAGING_CHANNELS_ENTITY,
} from '@rocketflare/shared/messaging/index'
import { and, asc, count, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  type MessagingMemberRow,
  messagingChannelMembers,
  messagingChannels,
} from '../../db/schema'
import {
  belongsToWorkspace,
  joinedChannel,
  readableChannel,
  requireWorkspaceMember,
} from '../access'
import { nudgeMembership } from '../nudges'

const PEOPLE_LIMIT = 50

const personColumns = {
  id: users.id,
  name: users.name,
  email: users.email,
  avatarUrl: users.avatarUrl,
}

function toChannel(
  ctx: RequestCtx,
  channel: MessagingChannelRow,
  membership: MessagingMemberRow | null,
  people: Person[],
  /** Who may take people out of it: `removersOf`. */
  remover: string | undefined
): Channel {
  const isMember = membership !== null
  const lastReadSeq = membership?.lastReadSeq ?? 0
  return {
    id: channel.id,
    kind: channel.kind,
    name: channel.name,
    createdByUserId: channel.createdByUserId,
    createdAt: channel.createdAt,
    isMember,
    canRemoveMembers: isMember && remover === ctx.userId,
    lastSeq: channel.lastSeq,
    lastReadSeq,
    unread: isMember && channel.lastSeq > lastReadSeq,
    people,
  }
}

/** The other people in each of these direct messages, in one query. */
async function otherPeople(ctx: RequestCtx, channelIds: string[]): Promise<Map<string, Person[]>> {
  const byChannel = new Map<string, Person[]>()
  if (!channelIds.length) return byChannel
  const rows = await ctx.db
    .select({ channelId: messagingChannelMembers.channelId, ...personColumns })
    .from(messagingChannelMembers)
    .innerJoin(users, eq(users.id, messagingChannelMembers.userId))
    .where(
      and(
        eq(messagingChannelMembers.tenantId, ctx.tenantId),
        inArray(messagingChannelMembers.channelId, channelIds),
        ne(messagingChannelMembers.userId, ctx.userId)
      )
    )
    .orderBy(asc(users.name), asc(users.email))
  for (const { channelId, ...person } of rows) {
    const list = byChannel.get(channelId)
    if (list) list.push(person)
    else byChannel.set(channelId, [person])
  }
  return byChannel
}

/**
 * Who may take people out of each of these private channels: its creator while in it, else whoever
 * has been in it longest. The members are read only for a channel its creator has left.
 */
async function removersOf(
  ctx: RequestCtx,
  channels: MessagingChannelRow[]
): Promise<Map<string, string>> {
  const ids = channels.filter(channel => channel.kind === 'private').map(channel => channel.id)
  const removers = new Map<string, string>()
  if (!ids.length) return removers
  const creators = await ctx.db
    .select({ channelId: messagingChannels.id, userId: messagingChannelMembers.userId })
    .from(messagingChannels)
    .innerJoin(
      messagingChannelMembers,
      and(
        eq(messagingChannelMembers.tenantId, messagingChannels.tenantId),
        eq(messagingChannelMembers.channelId, messagingChannels.id),
        eq(messagingChannelMembers.userId, messagingChannels.createdByUserId)
      )
    )
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), inArray(messagingChannels.id, ids)))
  for (const row of creators) removers.set(row.channelId, row.userId)
  const left = ids.filter(id => !removers.has(id))
  if (!left.length) return removers
  const longest = await ctx.db
    .selectDistinctOn([messagingChannelMembers.channelId], {
      channelId: messagingChannelMembers.channelId,
      userId: messagingChannelMembers.userId,
    })
    .from(messagingChannelMembers)
    .where(
      and(
        eq(messagingChannelMembers.tenantId, ctx.tenantId),
        inArray(messagingChannelMembers.channelId, left)
      )
    )
    // People added together joined at the same moment: their ids settle it.
    .orderBy(
      asc(messagingChannelMembers.channelId),
      asc(messagingChannelMembers.createdAt),
      asc(messagingChannelMembers.userId)
    )
  for (const row of longest) removers.set(row.channelId, row.userId)
  return removers
}

async function channelView(
  ctx: RequestCtx,
  channel: MessagingChannelRow,
  membership: MessagingMemberRow | null
): Promise<Channel> {
  const [people, removers] = await Promise.all([
    otherPeople(ctx, channel.kind === 'dm' ? [channel.id] : []),
    removersOf(ctx, membership ? [channel] : []),
  ])
  return toChannel(ctx, channel, membership, people.get(channel.id) ?? [], removers.get(channel.id))
}

/** 400 unless every id is a member of this workspace: one query. */
async function requirePeople(ctx: RequestCtx, userIds: string[]): Promise<void> {
  if (!userIds.length) return
  const rows = await ctx.db
    .select({ userId: tenantUsers.userId })
    .from(tenantUsers)
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        inArray(tenantUsers.userId, userIds),
        belongsToWorkspace
      )
    )
  if (rows.length !== userIds.length)
    ctx.badRequest('Only members of this workspace can be added', 'unknown_person')
}

/** The ids once each, lower-cased, without the caller's own. */
function otherIds(ctx: RequestCtx, userIds: string[]): string[] {
  return [...new Set(userIds.map(id => id.toLowerCase()))].filter(id => id !== ctx.userId)
}

function memberRows(tenantId: string, channel: MessagingChannelRow, userIds: string[]) {
  return userIds.map(userId => ({
    tenantId,
    channelId: channel.id,
    userId,
    // What was said before they arrived is not unread.
    lastReadSeq: channel.lastSeq,
  }))
}

function refuseDirectMessage(ctx: RequestCtx, channel: MessagingChannelRow): void {
  if (channel.kind === 'dm')
    ctx.forbidden('A direct message has a fixed set of people', 'direct_message_fixed')
}

export async function listChannels(ctx: RequestCtx): Promise<Channel[]> {
  await requireWorkspaceMember(ctx)
  const rows = await ctx.db
    .select({ channel: messagingChannels, membership: messagingChannelMembers })
    .from(messagingChannelMembers)
    .innerJoin(
      messagingChannels,
      and(
        eq(messagingChannels.tenantId, messagingChannelMembers.tenantId),
        eq(messagingChannels.id, messagingChannelMembers.channelId)
      )
    )
    .where(
      and(
        eq(messagingChannelMembers.tenantId, ctx.tenantId),
        eq(messagingChannelMembers.userId, ctx.userId)
      )
    )
    .orderBy(asc(messagingChannels.name), asc(messagingChannels.createdAt))
  const [people, removers] = await Promise.all([
    otherPeople(
      ctx,
      rows.filter(row => row.channel.kind === 'dm').map(row => row.channel.id)
    ),
    removersOf(
      ctx,
      rows.map(row => row.channel)
    ),
  ])
  return rows.map(row =>
    toChannel(
      ctx,
      row.channel,
      row.membership,
      people.get(row.channel.id) ?? [],
      removers.get(row.channel.id)
    )
  )
}

export async function browseChannels(
  ctx: RequestCtx,
  query: BrowseChannelsQuery
): Promise<{ items: BrowseChannel[]; total: number }> {
  await requireWorkspaceMember(ctx)
  const where = and(
    eq(messagingChannels.tenantId, ctx.tenantId),
    eq(messagingChannels.kind, 'public'),
    query.q ? ilike(messagingChannels.name, containsPattern(query.q)) : undefined
  )
  const { limit, offset } = pageWindow(query)
  // The page first, then its members alone: counted in one pass, every public channel's members
  // were read to show one page of them.
  const page = ctx.db
    .select({ id: messagingChannels.id, name: messagingChannels.name })
    .from(messagingChannels)
    .where(where)
    .orderBy(asc(messagingChannels.name))
    .limit(limit)
    .offset(offset)
    .as('page')
  const [rows, totals] = await Promise.all([
    ctx.db
      .select({
        id: page.id,
        name: page.name,
        memberCount: count(messagingChannelMembers.userId),
        isMember: sql<boolean>`coalesce(bool_or(${messagingChannelMembers.userId} = ${ctx.userId}), false)`,
      })
      .from(page)
      .leftJoin(
        messagingChannelMembers,
        and(
          eq(messagingChannelMembers.tenantId, ctx.tenantId),
          eq(messagingChannelMembers.channelId, page.id)
        )
      )
      .groupBy(page.id, page.name)
      .orderBy(asc(page.name)),
    ctx.db.select({ total: count() }).from(messagingChannels).where(where),
  ])
  return {
    // A public channel always has a name (the table's check).
    items: rows.map(row => ({ ...row, name: row.name ?? '' })),
    total: totals[0]?.total ?? 0,
  }
}

export async function createChannel(ctx: RequestCtx, input: CreateChannel): Promise<Channel> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  await requireWorkspaceMember(ctx)
  const userIds = otherIds(ctx, input.userIds)
  await requirePeople(ctx, userIds)
  const channel = await ctx.db.transaction(async tx => {
    const [row] = await tx
      .insert(messagingChannels)
      .values({
        tenantId: ctx.tenantId,
        kind: input.kind,
        name: input.name,
        createdByUserId: ctx.userId,
      })
      // Only public names are unique, so a private channel's name is never given away here.
      .onConflictDoNothing()
      .returning()
    if (!row) return null
    await tx
      .insert(messagingChannelMembers)
      .values(memberRows(ctx.tenantId, row, [ctx.userId, ...userIds]))
    return row
  })
  if (!channel) ctx.conflict('A public channel with this name already exists', 'channel_name_taken')
  await nudgeMembership(ctx, channel)
  // People with Browse open are not in it yet.
  if (channel.kind === 'public') ctx.nudge(MESSAGING_CHANNELS_ENTITY)
  const [membership] = await ctx.db
    .select()
    .from(messagingChannelMembers)
    .where(
      and(
        eq(messagingChannelMembers.tenantId, ctx.tenantId),
        eq(messagingChannelMembers.channelId, channel.id),
        eq(messagingChannelMembers.userId, ctx.userId)
      )
    )
  return toChannel(
    ctx,
    channel,
    membership ?? null,
    [],
    channel.kind === 'private' ? ctx.userId : undefined
  )
}

export async function startDirectMessage(
  ctx: RequestCtx,
  input: StartDirectMessage
): Promise<{ channel: Channel; created: boolean }> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  await requireWorkspaceMember(ctx)
  const others = otherIds(ctx, input.userIds)
  if (!others.length) ctx.badRequest('Choose someone else to message', 'no_recipients')
  await requirePeople(ctx, others)
  const everyone = [ctx.userId, ...others].sort()
  const dmKey = everyone.join(',')

  const result = await ctx.db.transaction(async tx => {
    // Two requests at once: the second waits on the unique `dm_key`, then reads the winner's row.
    const [inserted] = await tx
      .insert(messagingChannels)
      .values({ tenantId: ctx.tenantId, kind: 'dm', dmKey, createdByUserId: ctx.userId })
      .onConflictDoNothing()
      .returning()
    const [channel] = inserted
      ? [inserted]
      : await tx
          .select()
          .from(messagingChannels)
          .where(
            and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.dmKey, dmKey))
          )
    if (!channel) throw new Error('startDirectMessage: no conversation for its key')
    // Anyone who left the workspace and came back is put back in.
    const added = await tx
      .insert(messagingChannelMembers)
      .values(memberRows(ctx.tenantId, channel, everyone))
      .onConflictDoNothing()
      .returning({ userId: messagingChannelMembers.userId })
    return { channel, created: Boolean(inserted), changed: added.length > 0 }
  })

  if (result.changed) await nudgeMembership(ctx, result.channel)
  const { channel, membership } = await readableChannel(ctx, result.channel.id)
  return { channel: await channelView(ctx, channel, membership), created: result.created }
}

export async function getChannel(ctx: RequestCtx, channelId: string): Promise<Channel> {
  const { channel, membership } = await readableChannel(ctx, channelId)
  return channelView(ctx, channel, membership)
}

async function membersOf(
  ctx: RequestCtx,
  channel: MessagingChannelRow
): Promise<ChannelMembersResponse['items']> {
  const rows = await ctx.db
    .select(personColumns)
    .from(messagingChannelMembers)
    .innerJoin(users, eq(users.id, messagingChannelMembers.userId))
    .where(
      and(
        eq(messagingChannelMembers.tenantId, ctx.tenantId),
        eq(messagingChannelMembers.channelId, channel.id)
      )
    )
    .orderBy(asc(users.name), asc(users.email))
  return rows.map(row => ({ ...row, isCreator: row.id === channel.createdByUserId }))
}

export async function listMembers(ctx: RequestCtx, channelId: string) {
  const { channel } = await readableChannel(ctx, channelId)
  return membersOf(ctx, channel)
}

export async function addMembers(ctx: RequestCtx, channelId: string, input: AddChannelMembers) {
  const { channel } = await joinedChannel(ctx, channelId)
  refuseDirectMessage(ctx, channel)
  const userIds = otherIds(ctx, input.userIds)
  await requirePeople(ctx, userIds)
  if (userIds.length) {
    const added = await ctx.db
      .insert(messagingChannelMembers)
      .values(memberRows(ctx.tenantId, channel, userIds))
      .onConflictDoNothing()
      .returning({ userId: messagingChannelMembers.userId })
    if (added.length) await nudgeMembership(ctx, channel)
  }
  return membersOf(ctx, channel)
}

async function deleteMember(ctx: RequestCtx, channelId: string, userId: string): Promise<boolean> {
  const gone = await ctx.db
    .delete(messagingChannelMembers)
    .where(
      and(
        eq(messagingChannelMembers.tenantId, ctx.tenantId),
        eq(messagingChannelMembers.channelId, channelId),
        eq(messagingChannelMembers.userId, userId)
      )
    )
    .returning({ userId: messagingChannelMembers.userId })
  return gone.length > 0
}

export async function removeMember(
  ctx: RequestCtx,
  channelId: string,
  userId: string
): Promise<void> {
  const { channel, membership } = await readableChannel(ctx, channelId)
  refuseDirectMessage(ctx, channel)
  const removers = await removersOf(ctx, [channel])
  if (!membership || removers.get(channel.id) !== ctx.userId)
    ctx.forbidden('You cannot remove people from this channel', 'cannot_remove_members')
  const target = userId.toLowerCase()
  if (target === ctx.userId) ctx.badRequest('Leave the channel instead', 'leave_instead')
  if (!(await deleteMember(ctx, channel.id, target))) ctx.notFound('Not in this channel')
  await nudgeMembership(ctx, channel, [target])
}

export async function joinChannel(ctx: RequestCtx, channelId: string): Promise<Channel> {
  // Readable without a membership means public, so nothing else can be joined here.
  const { channel, membership } = await readableChannel(ctx, channelId)
  if (membership) return channelView(ctx, channel, membership)
  await ctx.db
    .insert(messagingChannelMembers)
    .values(memberRows(ctx.tenantId, channel, [ctx.userId]))
    .onConflictDoNothing()
  await nudgeMembership(ctx, channel)
  const joined = await joinedChannel(ctx, channel.id)
  return channelView(ctx, joined.channel, joined.membership)
}

export async function leaveChannel(ctx: RequestCtx, channelId: string): Promise<void> {
  const { channel } = await joinedChannel(ctx, channelId)
  refuseDirectMessage(ctx, channel)
  await deleteMember(ctx, channel.id, ctx.userId)
  await nudgeMembership(ctx, channel, [ctx.userId])
}

export async function listPeople(ctx: RequestCtx, query: PeopleQuery): Promise<Person[]> {
  await requireWorkspaceMember(ctx)
  const pattern = query.q ? containsPattern(query.q) : null
  return ctx.db
    .select(personColumns)
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        ne(tenantUsers.userId, ctx.userId),
        belongsToWorkspace,
        pattern ? or(ilike(users.name, pattern), ilike(users.email, pattern)) : undefined
      )
    )
    .orderBy(asc(users.name), asc(users.email))
    .limit(PEOPLE_LIMIT)
}
