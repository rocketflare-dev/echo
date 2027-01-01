/**
 * Channels, direct messages and who is in them. Every function takes the request and asserts the
 * caller's right itself; which channel they may open is `../access.ts`'s question. Ids a client
 * sent are lower-cased before they are compared or joined into a `dm_key`: the database reads
 * either case as the same person, so the code here must too.
 */
import { containsPattern, isUniqueViolation, transaction } from '@rocketflare/kit-sdk/db'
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
import {
  COMMUNITY_ADDRESS_TAKEN,
  COMMUNITY_HAS_A_PAGE,
  COMMUNITY_OWNERS_AND_ADMINS,
} from '@rocketflare/shared/community/index'
import { isGuestRole } from '@rocketflare/shared/guests/index'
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
  requireOwnerOrAdmin,
  requireWorkspaceMember,
} from '../access'
import { joinAccessGroup, removeFromChannel } from '../access-group'
import { mentionNotBlocked, refuseClosedDirectMessage } from '../blocking/rules'
import { nameIsTaken } from '../community/names'
import { isOpenToMembers, openToMembers, shownKind } from '../community/open'
import { removeGuest } from '../community/remove'
import { echoDmKey, isEchoConversation, notEchoConversation } from '../echo/conversation'
import { saysOwnersRead } from '../echo/oversight'
import { takeInvitedChannels } from '../guests/arrival'
import {
  emailSeenBy,
  guestsIn,
  isGuest,
  isNoGuest,
  knownTo,
  refuseGuest,
  teamIn,
} from '../guests/rules'
import { mentionableChannels } from '../mentions/permission'
import { forgetNoticedFor } from '../noticing/note'
import { nudgeHome } from '../noticing/nudge'
import { nudgeGuests, nudgeGuestsPresent, nudgeMembership, nudgeMentioned } from '../nudges'
import { otherPeople } from '../places'
import type { Db } from '../store'
import { admit, memberRows, waitingFor } from './admit'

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
    teamIds,
  }: {
    people: Person[]
    /** Who may take people out of it: `removersOf`. */
    remover: string | undefined
    unreadMentions?: number
    canMentionChannel: boolean
    guestIds?: string[]
    teamIds?: string[]
  }
): Channel {
  const isMember = membership !== null
  const lastReadSeq = membership?.lastReadSeq ?? 0
  const guest = isGuest(ctx)
  return {
    id: channel.id,
    kind: shownKind(channel),
    ...(channel.isCommunity && {
      community: true,
      ...(guest && !membership?.mayUpload && { mayUpload: false }),
    }),
    ...(isMember &&
      !guest &&
      (channel.isCommunity || (channel.kind === 'public' && guestIds?.length)) && {
        canRemoveGuests: true,
      }),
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
    ...(teamIds?.length && { teamIds }),
  }
}

const guestsOf = (ctx: PersonCtx, channels: MessagingChannelRow[]) =>
  guestsIn(
    ctx,
    channels.map(c => c.id)
  )

/** For a query with `messaging_channel_members` in its `from`. */
const notGuest = and(
  eq(tenantUsers.tenantId, messagingChannelMembers.tenantId),
  eq(tenantUsers.userId, messagingChannelMembers.userId),
  isNoGuest
)

/**
 * Who may take people out of each of these private channels: its creator while in it, else whoever
 * has been in it longest, and never a guest. The members are read only for a channel its creator has left.
 * A public or community channel has none: any of its members removes a guest, and nobody a colleague.
 */
export async function removersOf(
  ctx: PersonCtx,
  channels: MessagingChannelRow[]
): Promise<Map<string, string>> {
  const ids = channels.filter(c => c.kind === 'private' && !c.isCommunity).map(c => c.id)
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
  const [people, removers, unread, mentionable, read, guests, team] = await Promise.all([
    otherPeople(ctx, channel.kind === 'dm' ? [channel.id] : []),
    removersOf(ctx, mine),
    unreadMentionsIn(
      ctx,
      mine.map(c => c.id)
    ),
    mentionableChannels(ctx.db, ctx, mine, role),
    isEchoConversation(channel) && saysOwnersRead(ctx.db, ctx.tenantId),
    guestsOf(ctx, [channel]),
    teamIn(ctx, [channel]),
  ])
  return {
    ...toChannel(ctx, channel, membership, {
      people: people.get(channel.id) ?? [],
      remover: removers.get(channel.id),
      unreadMentions: unread.get(channel.id),
      canMentionChannel: mentionable.has(channel.id),
      guestIds: guests.get(channel.id),
      teamIds: team.get(channel.id),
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

/** Guests join one from its page alone, where a removal and the channel being closed are asked. */
function refuseGuestInCommunity(ctx: PersonCtx, guests: string[]): void {
  if (guests.length)
    ctx.conflict('People from outside join this channel from its page', COMMUNITY_HAS_A_PAGE)
}

/** The ids once each, lower-cased, without the caller's own. */
function otherIds(ctx: PersonCtx, userIds: string[]): string[] {
  return [...new Set(userIds.map(id => id.toLowerCase()))].filter(id => id !== ctx.userId)
}

/** Put people in a channel that is there already, and tell its people. */
export async function bringIn(
  ctx: RequestCtx,
  channel: MessagingChannelRow,
  userIds: string[],
  /** A guest is among them. */
  withGuest: boolean
): Promise<void> {
  const added = await ctx.db.transaction(tx => admit(tx, ctx, channel, userIds))
  if (!added.length) return
  await nudgeMembership(ctx, channel)
  if (withGuest) nudgeGuestsPresent(ctx, channel)
  nudgeMentioned(ctx, await waitingFor(ctx, channel.id, added))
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
    if (!isGuest(ctx)) continue
    // Their invitation is no longer waiting.
    await nudgeGuests(ctx, channel)
    nudgeGuestsPresent(ctx, channel)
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
  const [people, removers, unread, mentionable, guests, team] = await Promise.all([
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
    teamIn(ctx, channels),
  ])
  return rows.map(row =>
    toChannel(ctx, row.channel, row.membership, {
      people: people.get(row.channel.id) ?? [],
      remover: removers.get(row.channel.id),
      unreadMentions: unread.get(row.channel.id),
      canMentionChannel: mentionable.has(row.channel.id),
      guestIds: guests.get(row.channel.id),
      teamIds: team.get(row.channel.id),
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
    isOpenToMembers,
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
      isCommunity: messagingChannels.isCommunity,
    })
    .from(messagingChannels)
    .where(where)
    // The client groups community channels under their own heading: a group must not start again on a later page.
    .orderBy(asc(messagingChannels.isCommunity), asc(messagingChannels.name))
    .limit(limit)
    .offset(offset)
    .as('page')
  // Counted channel by channel: as an ordinary join, the planner may read every member of every channel instead.
  const people = ctx.db
    .select({
      total: count().as('total'),
      isMember:
        sql<boolean>`coalesce(bool_or(${messagingChannelMembers.userId} = ${ctx.userId}), false)`.as(
          'is_member'
        ),
    })
    .from(messagingChannelMembers)
    .where(
      and(
        eq(messagingChannelMembers.tenantId, ctx.tenantId),
        eq(messagingChannelMembers.channelId, page.id)
      )
    )
    .as('people')
  const [rows, totals] = await Promise.all([
    ctx.db
      .select({
        id: page.id,
        name: page.name,
        pictureFileId: page.pictureFileId,
        isCommunity: page.isCommunity,
        memberCount: people.total,
        isMember: people.isMember,
      })
      .from(page)
      .innerJoinLateral(people, sql`true`)
      .orderBy(asc(page.isCommunity), asc(page.name)),
    ctx.db.select({ total: count() }).from(messagingChannels).where(where),
  ])
  return {
    // A public channel always has a name (the table's check).
    items: rows.map(({ pictureFileId, isCommunity, ...row }) => ({
      ...row,
      name: row.name ?? '',
      ...(isCommunity && { community: true }),
      ...(pictureFileId && { pictureUrl: channelPictureUrl(row.id, pictureFileId) }),
    })),
    total: totals[0]?.total ?? 0,
  }
}

/** What may be made by this caller, checked: 400 or 403 otherwise. The first of three steps, then `insertChannel`, `channelMade`. */
export async function checkNewChannel(ctx: PersonCtx, input: CreateChannel) {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  await requireWorkspaceMember(ctx)
  refuseGuest(ctx, 'Guests cannot create channels')
  const { community } = input
  if (community)
    await requireOwnerOrAdmin(
      ctx,
      'Only owners and admins create a community channel',
      COMMUNITY_OWNERS_AND_ADMINS
    )
  const userIds = otherIds(ctx, input.userIds)
  const guests = await requirePeople(ctx, userIds)
  if (community) refuseGuestInCommunity(ctx, guests)
  return { ...input, userIds, guests }
}

/** The channel with its people, the caller among them. Within `tx`, so whatever is made with it stands or falls with it. */
export async function insertChannel(
  tx: Db,
  ctx: PersonCtx,
  { kind, name, community, userIds }: Awaited<ReturnType<typeof checkNewChannel>>
): Promise<MessagingChannelRow> {
  const taken = (): never =>
    ctx.conflict('A public channel with this name already exists', 'channel_name_taken')
  if (kind === 'public' && (await nameIsTaken(tx, ctx.tenantId, name))) return taken()
  const insert = tx.insert(messagingChannels).values({
    tenantId: ctx.tenantId,
    // Stored private, so whatever learns from public channels leaves it alone (`../community/open.ts`).
    kind: community ? 'private' : kind,
    name,
    createdByUserId: ctx.userId,
    ...(community && {
      isCommunity: true,
      communitySlug: community.slug,
      communityAbout: community.about,
    }),
  })
  // Only public names are unique, so a private channel's name is never given away here. A community
  // channel's address clashing is the one conflict it can have, and is told by `createChannel`.
  const [row] = community
    ? await insert.returning()
    : await insert.onConflictDoNothing().returning()
  if (!row) return taken()
  const everyone = [ctx.userId, ...userIds]
  await tx.insert(messagingChannelMembers).values(memberRows(ctx.tenantId, row, everyone))
  await joinAccessGroup(tx, ctx.tenantId, row, everyone)
  return row
}

/** After the commit: the open tabs. */
export async function channelMade(ctx: PersonCtx, channel: MessagingChannelRow): Promise<void> {
  await nudgeMembership(ctx, channel)
  // People with Browse open are not in it yet.
  if (openToMembers(channel)) ctx.nudge(MESSAGING_CHANNELS_ENTITY)
}

export async function createChannel(ctx: PersonCtx, input: CreateChannel): Promise<Channel> {
  const wanted = await checkNewChannel(ctx, input)
  const channel = await ctx.db
    .transaction(tx => insertChannel(tx, ctx, wanted))
    .catch(err => {
      if (isUniqueViolation(err, 'messaging_channels_community_slug_key'))
        ctx.conflict('Another channel already has this address', COMMUNITY_ADDRESS_TAKEN)
      throw err
    })
  await channelMade(ctx, channel)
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
    remover: channel.kind === 'private' && !channel.isCommunity ? ctx.userId : undefined,
    canMentionChannel: true,
    guestIds: wanted.guests,
    teamIds: wanted.community && [ctx.userId, ...wanted.userIds],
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
  if (channel.isCommunity) refuseGuestInCommunity(ctx, guests)
  if (userIds.length) await bringIn(ctx, channel, userIds, guests.length > 0)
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
  const guestsAlone = openToMembers(channel)
  const removers = await removersOf(ctx, [channel])
  if (!membership || (!guestsAlone && removers.get(channel.id) !== ctx.userId))
    ctx.forbidden('You cannot remove people from this channel', 'cannot_remove_members')
  const target = userId.toLowerCase()
  if (target === ctx.userId) ctx.badRequest('Leave the channel instead', 'leave_instead')
  if (guestsAlone) return removeGuest(ctx, channel, target)
  const waiting = await waitingFor(ctx, channel.id, [target])
  if (!(await takeOut(ctx, channel.id, target))) ctx.notFound('Not in this channel')
  await nudgeMembership(ctx, channel, [target])
  nudgeMentioned(ctx, waiting)
}

export async function joinChannel(ctx: RequestCtx, channelId: string): Promise<Channel> {
  refuseGuest(ctx, 'Guests cannot join channels')
  // Readable without a membership means public or community, so nothing else can be joined here. Only
  // colleagues come this way, whom no bar and no closed door holds; `admit` keeps a community channel's limit.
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
  await nudgeMembership(ctx, channel, [ctx.userId], { areGuests: isGuest(ctx) })
  if (isGuest(ctx)) nudgeGuestsPresent(ctx, channel)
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
