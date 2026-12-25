/**
 * What a person does with a channel's messages. Every function starts at `access.ts`, so the check
 * holds whatever route calls it.
 *
 * Every write locks the channel row first, then looks again at who is in the channel. So the writes
 * of one channel commit in `seq` and `rev` order, two retries of one send cannot both insert, and
 * someone removed while writing does not get it in.
 */

import { transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  type EditMessage,
  MESSAGE_CHANGES_MAX,
  type Message,
  type MessageChanges,
  type MessageChangesQuery,
  type MessagePage,
  type MessagePageQuery,
  type SendMessage,
} from '@rocketflare/shared/messages/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import { and, asc, desc, eq, gt, gte, lt, lte, type SQL, sql } from 'drizzle-orm'
import { messagingChannelMembers, messagingChannels, messagingMessages } from '../../db/schema'
import { joinedChannel, readableChannel } from '../access'
import { nudgeMessages, nudgeOwnChannels } from '../nudges'

type Db = RequestCtx['db']

const inChannel = (tenantId: string, channelId: string) =>
  and(eq(messagingMessages.tenantId, tenantId), eq(messagingMessages.channelId, channelId))

/** Messages with their authors, in one query. */
function selectMessages(db: Db, tenantId: string, where: SQL | undefined) {
  return db
    .select({
      message: messagingMessages,
      author: { id: users.id, name: users.name, avatarUrl: users.avatarUrl },
    })
    .from(messagingMessages)
    .leftJoin(users, eq(users.id, messagingMessages.authorUserId))
    .where(and(eq(messagingMessages.tenantId, tenantId), where))
}

type Found = Awaited<ReturnType<typeof selectMessages>>[number]

function toMessage({ message, author }: Found): Message {
  return {
    id: message.id,
    channelId: message.channelId,
    clientId: message.clientId,
    seq: message.seq,
    rev: message.rev,
    author,
    body: message.body,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    deletedAt: message.deletedAt,
  }
}

async function oneMessage(db: Db, ctx: RequestCtx, channelId: string, id: string) {
  const [found] = await selectMessages(
    db,
    ctx.tenantId,
    and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, id))
  )
  if (!found) ctx.notFound('Message not found')
  return toMessage(found)
}

/**
 * Lock the channel until the transaction ends, then read the caller's place in it (locked too, so a
 * removal waits). A private channel or direct message they have left is the 404 an absent one gives.
 */
async function lockChannel(tx: Db, ctx: RequestCtx, channelId: string) {
  // `no key update`: adding people to the channel is not held up.
  const [channel] = await tx
    .select({ kind: messagingChannels.kind })
    .from(messagingChannels)
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channelId)))
    .for('no key update')
  if (!channel) ctx.notFound('Channel not found')
  const [member] = await tx
    .select({ userId: messagingChannelMembers.userId })
    .from(messagingChannelMembers)
    .where(ownMembership(ctx.tenantId, ctx, channelId))
    .for('no key update')
  if (!member && channel.kind !== 'public') ctx.notFound('Channel not found')
  return { kind: channel.kind, isMember: Boolean(member) }
}

const ownMembership = (tenantId: string, ctx: RequestCtx, channelId: string) =>
  and(
    eq(messagingChannelMembers.tenantId, tenantId),
    eq(messagingChannelMembers.channelId, channelId),
    eq(messagingChannelMembers.userId, ctx.userId)
  )

/** The channel's next `rev`, and its next `seq` for a new message. */
async function takeNext(tx: Db, ctx: RequestCtx, channelId: string, what: 'send' | 'change') {
  const [next] = await tx
    .update(messagingChannels)
    .set({
      lastRev: sql`${messagingChannels.lastRev} + 1`,
      ...(what === 'send' ? { lastSeq: sql`${messagingChannels.lastSeq} + 1` } : {}),
    })
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channelId)))
    .returning({ seq: messagingChannels.lastSeq, rev: messagingChannels.lastRev })
  if (!next) ctx.notFound('Channel not found')
  return next
}

/** `created: false`: a retry, answered with the message the first try saved. */
export async function sendMessage(
  ctx: RequestCtx,
  { clientId, body }: SendMessage
): Promise<{ message: Message; created: boolean }> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const channelId = ctx.uuid('id')
  const { channel } = await joinedChannel(ctx, channelId)

  const sent = await transaction(ctx.db, async tx => {
    const { isMember } = await lockChannel(tx, ctx, channelId)
    if (!isMember) ctx.forbidden('Join this channel first', 'not_in_channel')

    const [saved] = await selectMessages(
      tx,
      ctx.tenantId,
      and(
        inChannel(ctx.tenantId, channelId),
        eq(messagingMessages.authorUserId, ctx.userId),
        eq(messagingMessages.clientId, clientId)
      )
    )
    if (saved) return { message: toMessage(saved), created: false }

    const { seq, rev } = await takeNext(tx, ctx, channelId, 'send')
    const [row] = await tx
      .insert(messagingMessages)
      .values({
        tenantId: ctx.tenantId,
        channelId,
        authorUserId: ctx.userId,
        clientId,
        seq,
        rev,
        body,
      })
      .returning({ id: messagingMessages.id })
    if (!row) throw new Error('sendMessage: insert returned no row')
    await tx
      .update(messagingChannelMembers)
      .set({ lastReadSeq: seq })
      .where(ownMembership(ctx.tenantId, ctx, channelId))
    return { message: await oneMessage(tx, ctx, channelId, row.id), created: true }
  })

  if (sent.created) await nudgeMessages(ctx, channel)
  return sent
}

/** The author's own, while they are still in the channel. Nobody else, whatever their role. */
export async function editMessage(ctx: RequestCtx, { body }: EditMessage): Promise<Message> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const channelId = ctx.uuid('id')
  const { channel } = await readableChannel(ctx, channelId)
  const messageId = ctx.uuid('messageId')

  const edited = await transaction(ctx.db, async tx => {
    const { isMember } = await lockChannel(tx, ctx, channelId)
    const message = await oneMessage(tx, ctx, channelId, messageId)
    if (message.author?.id !== ctx.userId) ctx.forbidden('Only its author can edit a message')
    if (!isMember) ctx.forbidden('Join this channel first', 'not_in_channel')
    if (message.deletedAt) ctx.conflict('This message was deleted', 'message_deleted')

    const { rev } = await takeNext(tx, ctx, channelId, 'change')
    await tx
      .update(messagingMessages)
      .set({ body, rev, editedAt: new Date() })
      .where(and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, messageId)))
    return oneMessage(tx, ctx, channelId, messageId)
  })

  await nudgeMessages(ctx, channel)
  return edited
}

/**
 * The author's own, while in the channel; in a public channel, anyone's for an owner or admin of the
 * workspace, joined or not. Deleting what is already deleted changes nothing.
 */
export async function deleteMessage(ctx: RequestCtx): Promise<Message> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const channelId = ctx.uuid('id')
  const { channel } = await readableChannel(ctx, channelId)
  const messageId = ctx.uuid('messageId')

  const result = await transaction(ctx.db, async tx => {
    const { kind, isMember } = await lockChannel(tx, ctx, channelId)
    const message = await oneMessage(tx, ctx, channelId, messageId)
    // The workspace's own role: a platform admin has no membership, so no say here.
    const [person] = await tx
      .select({ role: tenantUsers.role })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, ctx.tenantId), eq(tenantUsers.userId, ctx.userId)))
    const moderates = kind === 'public' && (person?.role === 'owner' || person?.role === 'admin')
    if (!moderates) {
      if (message.author?.id !== ctx.userId) ctx.forbidden('You cannot delete this message')
      if (!isMember) ctx.forbidden('Join this channel first', 'not_in_channel')
    }
    if (message.deletedAt) return { message, changed: false }

    const { rev } = await takeNext(tx, ctx, channelId, 'change')
    await tx
      .update(messagingMessages)
      .set({ body: '', rev, deletedAt: new Date() })
      .where(and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, messageId)))
    return { message: await oneMessage(tx, ctx, channelId, messageId), changed: true }
  })

  if (result.changed) await nudgeMessages(ctx, channel)
  return result.message
}

/** One page, cut by `seq`: each side reads `limit + 1` rows of the index at most. */
export async function readMessages(
  ctx: RequestCtx,
  { before, after, around, limit }: MessagePageQuery
): Promise<MessagePage> {
  const channelId = ctx.uuid('id')
  // Its `lastRev` is read before the messages, so asking from it misses nothing.
  const { channel } = await readableChannel(ctx, channelId)
  const seq = messagingMessages.seq

  /** Up to `count` messages going one way, oldest first, and whether there are more that way. */
  async function side(direction: 'older' | 'newer', bound: SQL | undefined, count: number) {
    const found = await selectMessages(
      ctx.db,
      ctx.tenantId,
      and(inChannel(ctx.tenantId, channelId), bound)
    )
      .orderBy(direction === 'older' ? desc(seq) : asc(seq))
      .limit(count + 1)
    const items = found.slice(0, count).map(toMessage)
    if (direction === 'older') items.reverse()
    return { items, more: found.length > count }
  }
  /** Is there any message on the far side of the cursor? */
  const any = async (bound: SQL) => (await side('older', bound, 0)).more

  const page = (items: Message[], hasOlder: boolean, hasNewer: boolean): MessagePage => ({
    items,
    hasOlder,
    hasNewer,
    rev: channel.lastRev,
  })

  if (around !== undefined) {
    const half = Math.floor(limit / 2)
    const older = await side('older', lt(seq, around), half)
    const newer = await side('newer', gte(seq, around), limit - half)
    return page([...older.items, ...newer.items], older.more, newer.more)
  }
  if (after !== undefined) {
    const newer = await side('newer', gt(seq, after), limit)
    return page(newer.items, await any(lte(seq, after)), newer.more)
  }
  const older = await side('older', before === undefined ? undefined : lt(seq, before), limit)
  const hasNewer = before === undefined ? false : await any(gte(seq, before))
  return page(older.items, older.more, hasNewer)
}

/** What was sent, edited or deleted after `since`, or `reset` when that is too much to replay. */
export async function readChanges(
  ctx: RequestCtx,
  { since }: MessageChangesQuery
): Promise<MessageChanges> {
  const channelId = ctx.uuid('id')
  const { channel } = await readableChannel(ctx, channelId)
  const found = await selectMessages(
    ctx.db,
    ctx.tenantId,
    and(inChannel(ctx.tenantId, channelId), gt(messagingMessages.rev, since))
  )
    .orderBy(asc(messagingMessages.rev))
    .limit(MESSAGE_CHANGES_MAX + 1)
  const reset = found.length > MESSAGE_CHANGES_MAX
  return { items: reset ? [] : found.map(toMessage), rev: channel.lastRev, reset }
}

/** Forward only, and never past the newest message. */
export async function markRead(ctx: RequestCtx, upTo: number): Promise<void> {
  const channelId = ctx.uuid('id')
  const { channel } = await joinedChannel(ctx, channelId)
  const seq = Math.min(upTo, channel.lastSeq)
  const moved = await ctx.db
    .update(messagingChannelMembers)
    .set({ lastReadSeq: seq })
    .where(
      and(ownMembership(ctx.tenantId, ctx, channelId), lt(messagingChannelMembers.lastReadSeq, seq))
    )
    .returning({ userId: messagingChannelMembers.userId })
  if (moved.length) nudgeOwnChannels(ctx)
}
