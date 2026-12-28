/**
 * Channels, direct messages and who is in them. Every function takes the request and asserts the
 * caller's right itself; which channel they may open is `../access.ts`'s question. Ids a client
 * sent are lower-cased before they are compared or joined into a `dm_key`: the database reads
 * either case as the same person, so the code here must too.
 */
import { containsPattern } from '@rocketflare/kit-sdk/db'
import { pageWindow, type RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { channelPictureUrl } from '@rocketflare/shared/channel-settings/index'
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
import { and, asc, count, eq, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import { assertEchoOn } from '../../../ask-echo/public'
import {
  type MessagingChannelRow,
  type MessagingMemberRow,
  messagingChannelMembers,
  messagingChannels,
  messagingMentions,
  messagingPlacedMembers,
} from '../../db/schema'
import {
  belongsToWorkspace,
  joinedChannel,
  readableChannel,
  requireWorkspaceMember,
} from '../access'
import { joinAccessGroup, removeFromChannel } from '../access-group'
import { mentionNotBlocked, refuseClosedDirectMessage } from '../blocking/rules'
import { echoDmKey, isEchoConversation, notEchoConversation } from '../echo/conversation'
import { saysOwnersRead } from '../echo/oversight'
import { mentionableChannels } from '../mentions/permission'
import { nudgeMembership, nudgeMentioned } from '../nudges'
import { otherPeople } from '../places'
import type { Db } from '../store'
import { joinWaitingThreads } from '../threads/members'

const PEOPLE_LIMIT = 50

export const personColumns = {
  id: users.id,
  name: users.name,
  email: users.email,
  avatarUrl: users.avatarUrl,
}

function toChannel(
  ctx: RequestCtx,
  channel: MessagingChannelRow,
  membership: MessagingMemberRow | null,
  {
    people,
    remover,
    unreadMentions = 0,
    canMentionChannel,
  }: {
    people: Person[]
    /** Who may take people out of it: `removersOf`. */
    remover: string | undefined
    unreadMentions?: number
    canMentionChannel: boolean
  }
): Channel {
  const isMember = membership !== null
  const lastReadSeq = membership?.lastReadSeq ?? 0
  return {
    id: channel.id,
    kind: channel.kind,
    withEcho: isEchoConversation(channel),
    name: channel.name,
    createdByUserId: channel.createdByUserId,
    createdAt: channel.createdAt,
    isMember,
    canRemoveMembers: isMember && remover === ctx.userId,
    lastSeq: channel.lastSeq,
    lastReadSeq,
    unread: isMember && channel.lastSeq > lastReadSeq,
    unreadMentions,
    canMentionChannel,
    notify: membership?.notify ?? 'mentions',
    people,
    ...(channel.pictureFileId && {
      pictureUrl: channelPictureUrl(channel.id, channel.pictureFileId),
    }),
  }
}

/**
 * Who may take people out of each of these private channels: its creator while in it, else whoever
 * has been in it longest. The members are read only for a channel its creator has left.
 */
export async function removersOf(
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

/** Unread mentions of the caller in each of these channels, in one query. */
async function unreadMentionsIn(ctx: RequestCtx, channelIds: string[]) {
  if (!channelIds.length) return new Map<string, number>()
  const m = messagingMentions
  const rows = await ctx.db
    .select({ channelId: m.channelId, unread: count() })
    .from(m)
    .where(
      and(
        eq(m.tenantId, ctx.tenantId),
        eq(m.userId, ctx.userId),
        inArray(m.channelId, channelIds),
        isNull(m.readAt),
        mentionNotBlocked(ctx.db, ctx.tenantId)
      )
    )
    .groupBy(m.channelId)
  return new Map(rows.map(row => [row.channelId, row.unread]))
}

export async function channelView(
  ctx: RequestCtx,
  channel: MessagingChannelRow,
  membership: MessagingMemberRow | null
): Promise<Channel> {
  const mine = membership ? [channel] : []
  const [people, removers, unread, mentionable, read] = await Promise.all([
    otherPeople(ctx, channel.kind === 'dm' ? [channel.id] : []),
    removersOf(ctx, mine),
    unreadMentionsIn(
      ctx,
      mine.map(c => c.id)
    ),
    mentionableChannels(ctx.db, ctx, mine),
    isEchoConversation(channel) && saysOwnersRead(ctx.db, ctx.tenantId),
  ])
  return {
    ...toChannel(ctx, channel, membership, {
      people: people.get(channel.id) ?? [],
      remover: removers.get(channel.id),
      unreadMentions: unread.get(channel.id),
      canMentionChannel: mentionable.has(channel.id),
    }),
    ...(read && { ownersRead: true }),
  }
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

/**
 * Put people in, under the same lock a message is written with, so one naming them cannot slip
 * between their arrival and the threads they are owed.
 */
async function admit(
  tx: Db,
  ctx: RequestCtx,
  channel: MessagingChannelRow,
  userIds: string[]
): Promise<string[]> {
  await tx
    .select({ id: messagingChannels.id })
    .from(messagingChannels)
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channel.id)))
    .for('no key update')
  const added = await tx
    .insert(messagingChannelMembers)
    .values(memberRows(ctx.tenantId, channel, userIds))
    .onConflictDoNothing()
    .returning({ userId: messagingChannelMembers.userId })
  const ids = added.map(row => row.userId)
  await joinAccessGroup(tx, ctx.tenantId, channel, ids)
  await joinWaitingThreads(tx, ctx, channel.id, ids)
  return ids
}

/** Which of these people have a mention in this channel: it appears or goes. */
async function waitingFor(ctx: RequestCtx, channelId: string, userIds: string[]) {
  if (!userIds.length) return []
  const m = messagingMentions
  const found = await ctx.db
    .selectDistinct({ userId: m.userId })
    .from(m)
    .where(
      and(eq(m.tenantId, ctx.tenantId), eq(m.channelId, channelId), inArray(m.userId, userIds))
    )
  return found.map(row => row.userId)
}

export function refuseDirectMessage(ctx: RequestCtx, channel: MessagingChannelRow): void {
  if (channel.kind === 'dm')
    ctx.forbidden('A direct message has a fixed set of people', 'direct_message_fixed')
}

/**
 * Put someone new to the workspace in its starting channels. There is no one place that every way of joining
 * passes through, so it is done when they first ask for their channels.
 */
async function placeNewcomer(ctx: RequestCtx): Promise<void> {
  const joined = await ctx.db.transaction(async tx => {
    // Two first requests at once: the second waits here, then finds it done.
    const [first] = await tx
      .insert(messagingPlacedMembers)
      .values({ tenantId: ctx.tenantId, userId: ctx.userId })
      .onConflictDoNothing()
      .returning({ userId: messagingPlacedMembers.userId })
    if (!first) return []
    const starting = await tx
      .select()
      .from(messagingChannels)
      .where(
        and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.isStarting, true))
      )
      // Everyone locks them in one order.
      .orderBy(asc(messagingChannels.id))
    const entered: MessagingChannelRow[] = []
    for (const channel of starting)
      if ((await admit(tx, ctx, channel, [ctx.userId])).length) entered.push(channel)
    return entered
  })
  for (const channel of joined) await nudgeMembership(ctx, channel)
}

export async function listChannels(ctx: RequestCtx): Promise<Channel[]> {
  if (!(await requireWorkspaceMember(ctx)).placed) await placeNewcomer(ctx)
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
        eq(messagingChannelMembers.userId, ctx.userId),
        // Opened by its own route: in no list, and in no unread total.
        notEchoConversation()
      )
    )
    .orderBy(asc(messagingChannels.name), asc(messagingChannels.createdAt))
  const channels = rows.map(row => row.channel)
  const [people, removers, unread, mentionable] = await Promise.all([
    otherPeople(
      ctx,
      channels.filter(c => c.kind === 'dm').map(c => c.id)
    ),
    removersOf(ctx, channels),
    unreadMentionsIn(
      ctx,
      channels.map(c => c.id)
    ),
    mentionableChannels(ctx.db, ctx, channels),
  ])
  return rows.map(row =>
    toChannel(ctx, row.channel, row.membership, {
      people: people.get(row.channel.id) ?? [],
      remover: removers.get(row.channel.id),
      unreadMentions: unread.get(row.channel.id),
      canMentionChannel: mentionable.has(row.channel.id),
    })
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
    .select({
      id: messagingChannels.id,
      name: messagingChannels.name,
      pictureFileId: messagingChannels.pictureFileId,
    })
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
        pictureFileId: page.pictureFileId,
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
      .groupBy(page.id, page.name, page.pictureFileId)
      .orderBy(asc(page.name)),
    ctx.db.select({ total: count() }).from(messagingChannels).where(where),
  ])
  return {
    // A public channel always has a name (the table's check).
    items: rows.map(({ pictureFileId, ...row }) => ({
      ...row,
      name: row.name ?? '',
      ...(pictureFileId && { pictureUrl: channelPictureUrl(row.id, pictureFileId) }),
    })),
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
    await joinAccessGroup(tx, ctx.tenantId, row, [ctx.userId, ...userIds])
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
  return toChannel(ctx, channel, membership ?? null, {
    people: [],
    remover: channel.kind === 'private' ? ctx.userId : undefined,
    canMentionChannel: true,
  })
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
    const added = await admit(tx, ctx, channel, everyone)
    // Refused, it is undone. One already there with both in it is only opened, to be read.
    if (inserted || added.length) await refuseClosedDirectMessage(tx, ctx, channel)
    return { channel, created: Boolean(inserted), added }
  })

  if (result.added.length) {
    await nudgeMembership(ctx, result.channel)
    nudgeMentioned(ctx, await waitingFor(ctx, result.channel.id, result.added))
  }
  const { channel, membership } = await readableChannel(ctx, result.channel.id)
  return { channel: await channelView(ctx, channel, membership), created: result.created }
}

/** The caller's own conversation with Echo, made on first use. Nobody is ever added to it. */
export async function openEchoConversation(
  ctx: RequestCtx
): Promise<{ channel: Channel; created: boolean }> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  await requireWorkspaceMember(ctx)
  await assertEchoOn(ctx)
  const dmKey = echoDmKey(ctx.userId)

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
    if (!channel) throw new Error('openEchoConversation: no conversation for its key')
    // Someone who left the workspace and came back is put back in.
    await tx
      .insert(messagingChannelMembers)
      .values(memberRows(ctx.tenantId, channel, [ctx.userId]))
      .onConflictDoNothing()
    return { id: channel.id, created: Boolean(inserted) }
  })

  const { channel, membership } = await readableChannel(ctx, result.id)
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
    const added = await ctx.db.transaction(tx => admit(tx, ctx, channel, userIds))
    if (added.length) {
      await nudgeMembership(ctx, channel)
      nudgeMentioned(ctx, await waitingFor(ctx, channel.id, added))
    }
  }
  return membersOf(ctx, channel)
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
  const waiting = await waitingFor(ctx, channel.id, [target])
  if (!(await removeFromChannel(ctx.db, ctx.tenantId, channel.id, target)))
    ctx.notFound('Not in this channel')
  await nudgeMembership(ctx, channel, [target])
  nudgeMentioned(ctx, waiting)
}

export async function joinChannel(ctx: RequestCtx, channelId: string): Promise<Channel> {
  // Readable without a membership means public, so nothing else can be joined here.
  const { channel, membership } = await readableChannel(ctx, channelId)
  if (membership) return channelView(ctx, channel, membership)
  const added = await ctx.db.transaction(tx => admit(tx, ctx, channel, [ctx.userId]))
  await nudgeMembership(ctx, channel)
  nudgeMentioned(ctx, await waitingFor(ctx, channel.id, added))
  const joined = await joinedChannel(ctx, channel.id)
  return channelView(ctx, joined.channel, joined.membership)
}

export async function leaveChannel(ctx: RequestCtx, channelId: string): Promise<void> {
  const { channel } = await joinedChannel(ctx, channelId)
  refuseDirectMessage(ctx, channel)
  const waiting = await waitingFor(ctx, channel.id, [ctx.userId])
  await removeFromChannel(ctx.db, ctx.tenantId, channel.id, ctx.userId)
  await nudgeMembership(ctx, channel, [ctx.userId])
  nudgeMentioned(ctx, waiting)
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
