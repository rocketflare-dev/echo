/**
 * Channels, direct messages and who is in them. Every function takes the request and asserts the
 * caller's right itself; which channel they may open is `../access.ts`'s question. Ids a client
 * sent are lower-cased before they are compared or joined into a `dm_key`: the database reads
 * either case as the same person, so the code here must too.
 */
import { containsPattern, transaction } from '@rocketflare/kit-sdk/db'
import { type PersonCtx, pageWindow, type RequestCtx } from '@rocketflare/kit-sdk/http'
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
import { GUESTS_IN_PRIVATE_CHANNELS, isGuestRole } from '@rocketflare/shared/guests/index'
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
  checkedBeside,
  joinedChannel,
  readableChannel,
  requireWorkspaceMember,
} from '../access'
import { joinAccessGroup, removeFromChannel } from '../access-group'
import { mentionNotBlocked, refuseClosedDirectMessage } from '../blocking/rules'
import { echoDmKey, isEchoConversation, notEchoConversation } from '../echo/conversation'
import { saysOwnersRead } from '../echo/oversight'
import { takeInvitedChannels } from '../guests/arrival'
import {
  emailSeenBy,
  guestsIn,
  isGuest,
  knownTo,
  readsChannel,
  readsPublicChannels,
  refuseGuest,
} from '../guests/rules'
import { mentionableChannels } from '../mentions/permission'
import { forgetNoticedFor } from '../noticing/note'
import { nudgeHome } from '../noticing/nudge'
import { nudgeGuests, nudgeMembership, nudgeMentioned } from '../nudges'
import { otherPeople } from '../places'
import type { Db } from '../store'
import { joinWaitingThreads } from '../threads/members'

const PEOPLE_LIMIT = 50

/** A person as this reader gets them. */
export const personColumns = (ctx: PersonCtx) => ({
  id: users.id,
  name: users.name,
  email: emailSeenBy(ctx),
  avatarUrl: users.avatarUrl,
})

function toChannel(
  ctx: PersonCtx,
  channel: MessagingChannelRow,
  membership: MessagingMemberRow | null,
  {
    people,
    remover,
    unreadMentions = 0,
    canMentionChannel,
    guestIds,
  }: {
    people: Person[]
    /** Who may take people out of it: `removersOf`. */
    remover: string | undefined
    unreadMentions?: number
    canMentionChannel: boolean
    guestIds?: string[]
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
    ...(guestIds?.length && { guestIds }),
  }
}

/** A guest is in no public channel, so only the others are asked about. */
const guestsOf = (ctx: PersonCtx, channels: MessagingChannelRow[]) =>
  guestsIn(
    ctx,
    channels.filter(c => c.kind !== 'public').map(c => c.id)
  )

/** For a query with `messaging_channel_members` in its `from`. */
const notGuest = and(
  eq(tenantUsers.tenantId, messagingChannelMembers.tenantId),
  eq(tenantUsers.userId, messagingChannelMembers.userId),
  readsPublicChannels
)

/**
 * Who may take people out of each of these private channels: its creator while in it, else whoever
 * has been in it longest, and never a guest. The members are read only for a channel its creator has left.
 */
export async function removersOf(
  ctx: PersonCtx,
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
    .innerJoin(tenantUsers, notGuest)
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
    .innerJoin(tenantUsers, notGuest)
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
async function unreadMentionsIn(ctx: PersonCtx, channelIds: string[]) {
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
        mentionNotBlocked(ctx.db, ctx.tenantId, ctx.userId)
      )
    )
    .groupBy(m.channelId)
  return new Map(rows.map(row => [row.channelId, row.unread]))
}

export async function channelView(
  ctx: PersonCtx,
  channel: MessagingChannelRow,
  membership: MessagingMemberRow | null,
  /** As `readableChannel` read it. */
  role?: string
): Promise<Channel> {
  const mine = membership ? [channel] : []
  const [people, removers, unread, mentionable, read, guests] = await Promise.all([
    otherPeople(ctx, channel.kind === 'dm' ? [channel.id] : []),
    removersOf(ctx, mine),
    unreadMentionsIn(
      ctx,
      mine.map(c => c.id)
    ),
    mentionableChannels(ctx.db, ctx, mine, role),
    isEchoConversation(channel) && saysOwnersRead(ctx.db, ctx.tenantId),
    guestsOf(ctx, [channel]),
  ])
  return {
    ...toChannel(ctx, channel, membership, {
      people: people.get(channel.id) ?? [],
      remover: removers.get(channel.id),
      unreadMentions: unread.get(channel.id),
      canMentionChannel: mentionable.has(channel.id),
      guestIds: guests.get(channel.id),
    }),
    ...(read && { ownersRead: true }),
  }
}

/**
 * 400 unless every id is a member of this workspace the caller may know of: one query. Answers which of
 * them are guests.
 */
async function requirePeople(ctx: PersonCtx, userIds: string[]): Promise<string[]> {
  if (!userIds.length) return []
  const rows = await ctx.db
    .select({ userId: tenantUsers.userId, role: tenantUsers.role })
    .from(tenantUsers)
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        inArray(tenantUsers.userId, userIds),
        belongsToWorkspace,
        knownTo(ctx, tenantUsers.userId)
      )
    )
  if (rows.length !== userIds.length)
    ctx.badRequest('Only members of this workspace can be added', 'unknown_person')
  return rows.filter(row => isGuestRole(row.role)).map(row => row.userId)
}

function refuseGuestInPublic(ctx: PersonCtx, kind: string, guests: string[]): void {
  if (kind === 'public' && guests.length)
    ctx.forbidden('A guest can only be in private channels', GUESTS_IN_PRIVATE_CHANNELS)
}

/** The ids once each, lower-cased, without the caller's own. */
function otherIds(ctx: PersonCtx, userIds: string[]): string[] {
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
  ctx: PersonCtx,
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

/** Put people in a channel that is there already, and tell its people. */
export async function bringIn(
  ctx: RequestCtx,
  channel: MessagingChannelRow,
  userIds: string[]
): Promise<void> {
  const added = await ctx.db.transaction(tx => admit(tx, ctx, channel, userIds))
  if (!added.length) return
  await nudgeMembership(ctx, channel)
  nudgeMentioned(ctx, await waitingFor(ctx, channel.id, added))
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
 * Put someone new to the workspace in its starting channels, or a guest in the ones they were invited to.
 * There is no one place that every way of joining passes through, so it is done when they first ask for their
 * channels. Leaving the workspace forgets that it was done.
 */
async function placeNewcomer(ctx: PersonCtx): Promise<void> {
  const joined = await ctx.db.transaction(async tx => {
    // Two first requests at once: the second waits here, then finds it done.
    const [first] = await tx
      .insert(messagingPlacedMembers)
      .values({ tenantId: ctx.tenantId, userId: ctx.userId })
      .onConflictDoNothing()
      .returning({ userId: messagingPlacedMembers.userId })
    if (!first) return []
    const starting = isGuest(ctx)
      ? await takeInvitedChannels(tx, ctx)
      : await tx
          .select()
          .from(messagingChannels)
          .where(
            and(
              eq(messagingChannels.tenantId, ctx.tenantId),
              eq(messagingChannels.isStarting, true)
            )
          )
          // Everyone locks them in one order.
          .orderBy(asc(messagingChannels.id))
    const entered: MessagingChannelRow[] = []
    for (const channel of starting)
      if ((await admit(tx, ctx, channel, [ctx.userId])).length) entered.push(channel)
    return entered
  })
  for (const channel of joined) {
    await nudgeMembership(ctx, channel)
    // Their invitation is no longer waiting.
    if (isGuest(ctx)) await nudgeGuests(ctx, channel)
  }
}

export async function listChannels(ctx: PersonCtx): Promise<Channel[]> {
  const [{ placed, role }, rows] = await checkedBeside(requireWorkspaceMember(ctx), ownRows(ctx))
  if (placed) return ownChannels(ctx, rows, role)
  await placeNewcomer(ctx)
  return ownChannels(ctx, await ownRows(ctx), role)
}

/** As `listChannels`, writing nothing: someone new, not placed yet, is in none. */
export async function joinedChannels(ctx: PersonCtx): Promise<Channel[]> {
  const [{ role }, rows] = await checkedBeside(requireWorkspaceMember(ctx), ownRows(ctx))
  return ownChannels(ctx, rows, role)
}

/** Only those the caller is in, by the query itself. */
const ownRows = async (ctx: PersonCtx) =>
  ctx.db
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
        readsChannel(ctx),
        // Opened by its own route: in no list, and in no unread total.
        notEchoConversation()
      )
    )
    .orderBy(asc(messagingChannels.name), asc(messagingChannels.createdAt))

async function ownChannels(
  ctx: PersonCtx,
  rows: Awaited<ReturnType<typeof ownRows>>,
  role: string
): Promise<Channel[]> {
  const channels = rows.map(row => row.channel)
  const [people, removers, unread, mentionable, guests] = await Promise.all([
    otherPeople(
      ctx,
      channels.filter(c => c.kind === 'dm').map(c => c.id)
    ),
    removersOf(ctx, channels),
    unreadMentionsIn(
      ctx,
      channels.map(c => c.id)
    ),
    mentionableChannels(ctx.db, ctx, channels, role),
    guestsOf(ctx, channels),
  ])
  return rows.map(row =>
    toChannel(ctx, row.channel, row.membership, {
      people: people.get(row.channel.id) ?? [],
      remover: removers.get(row.channel.id),
      unreadMentions: unread.get(row.channel.id),
      canMentionChannel: mentionable.has(row.channel.id),
      guestIds: guests.get(row.channel.id),
    })
  )
}

export async function browseChannels(
  ctx: PersonCtx,
  query: BrowseChannelsQuery
): Promise<{ items: BrowseChannel[]; total: number }> {
  await requireWorkspaceMember(ctx)
  refuseGuest(ctx, 'Guests cannot browse channels')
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

export async function createChannel(ctx: PersonCtx, input: CreateChannel): Promise<Channel> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  await requireWorkspaceMember(ctx)
  refuseGuest(ctx, 'Guests cannot create channels')
  const userIds = otherIds(ctx, input.userIds)
  const guests = await requirePeople(ctx, userIds)
  refuseGuestInPublic(ctx, input.kind, guests)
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
    guestIds: guests,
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
  const { channel, membership, role } = await readableChannel(ctx, result.channel.id)
  return { channel: await channelView(ctx, channel, membership, role), created: result.created }
}

/** The caller's own conversation with Echo, made on first use. Nobody is ever added to it. */
export async function openEchoConversation(
  ctx: PersonCtx
): Promise<{ channel: Channel; created: boolean }> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  await requireWorkspaceMember(ctx)
  refuseGuest(ctx, 'Guests cannot ask Echo')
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

  const { channel, membership, role } = await readableChannel(ctx, result.id)
  return { channel: await channelView(ctx, channel, membership, role), created: result.created }
}

export async function getChannel(ctx: RequestCtx, channelId: string): Promise<Channel> {
  const { channel, membership, role } = await readableChannel(ctx, channelId)
  return channelView(ctx, channel, membership, role)
}

async function membersOf(
  ctx: RequestCtx,
  channel: MessagingChannelRow
): Promise<ChannelMembersResponse['items']> {
  const rows = await ctx.db
    .select(personColumns(ctx))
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
  refuseGuest(ctx, 'Guests cannot add people')
  const { channel } = await joinedChannel(ctx, channelId)
  refuseDirectMessage(ctx, channel)
  const userIds = otherIds(ctx, input.userIds)
  const guests = await requirePeople(ctx, userIds)
  refuseGuestInPublic(ctx, channel.kind, guests)
  if (userIds.length) await bringIn(ctx, channel, userIds)
  return membersOf(ctx, channel)
}

/** Out of the channel, and with them what Echo found there for their Home. */
async function takeOut(ctx: RequestCtx, channelId: string, userId: string): Promise<boolean> {
  const { gone, forgot } = await transaction(ctx.db, async tx => {
    const gone = await removeFromChannel(tx, ctx.tenantId, channelId, userId)
    return { gone, forgot: await forgetNoticedFor(tx, ctx.tenantId, channelId, userId) }
  })
  if (forgot) nudgeHome(ctx, [userId])
  return gone
}

export async function removeMember(
  ctx: RequestCtx,
  channelId: string,
  userId: string
): Promise<void> {
  refuseGuest(ctx, 'Guests cannot remove people')
  const { channel, membership } = await readableChannel(ctx, channelId)
  refuseDirectMessage(ctx, channel)
  const removers = await removersOf(ctx, [channel])
  if (!membership || removers.get(channel.id) !== ctx.userId)
    ctx.forbidden('You cannot remove people from this channel', 'cannot_remove_members')
  const target = userId.toLowerCase()
  if (target === ctx.userId) ctx.badRequest('Leave the channel instead', 'leave_instead')
  const waiting = await waitingFor(ctx, channel.id, [target])
  if (!(await takeOut(ctx, channel.id, target))) ctx.notFound('Not in this channel')
  await nudgeMembership(ctx, channel, [target])
  nudgeMentioned(ctx, waiting)
}

export async function joinChannel(ctx: RequestCtx, channelId: string): Promise<Channel> {
  refuseGuest(ctx, 'Guests cannot join channels')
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
  await takeOut(ctx, channel.id, ctx.userId)
  await nudgeMembership(ctx, channel, [ctx.userId])
  nudgeMentioned(ctx, waiting)
}

export async function listPeople(ctx: RequestCtx, query: PeopleQuery): Promise<Person[]> {
  await requireWorkspaceMember(ctx)
  const pattern = query.q ? containsPattern(query.q) : null
  return ctx.db
    .select(personColumns(ctx))
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        ne(tenantUsers.userId, ctx.userId),
        belongsToWorkspace,
        knownTo(ctx, tenantUsers.userId),
        // A guest is not told an address, so none of theirs finds anyone.
        pattern ? or(ilike(users.name, pattern), ilike(emailSeenBy(ctx), pattern)) : undefined
      )
    )
    .orderBy(asc(users.name), asc(users.email))
    .limit(PEOPLE_LIMIT)
}
