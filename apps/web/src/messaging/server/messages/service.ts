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
import {
  type EditMessage,
  MESSAGE_CHANGES_MAX,
  type Message,
  type MessageChanges,
  type MessageChangesQuery,
  type MessagePage,
  type MessagePageQuery,
  type SendMessage,
  type SentMessage,
} from '@rocketflare/shared/messages/index'
import { MESSAGING_CHANNEL_SUBJECT, PUSH_MESSAGE_JOB } from '@rocketflare/shared/messaging/index'
import { and, asc, eq, gt, isNull, lt, sql } from 'drizzle-orm'
import { assertEchoOn } from '../../../ask-echo/public'
import { messagingChannelMembers, messagingMessages, messagingReactions } from '../../db/schema'
import { joinedChannel, readableChannel } from '../access'
import { asksEcho, echoIsOn, mayAskEcho, postThinking } from '../echo/ask'
import { clearedBetween } from '../echo/clear'
import { isEchoConversation } from '../echo/conversation'
import { startEcho } from '../echo/job'
import { endReply } from '../echo/reply'
import { toMessage, toMessages } from '../extras'
import { attachFiles, deleteBytes, removeFiles } from '../files/service'
import {
  addMentions,
  editMentions,
  notInChannel,
  readMentions,
  removeMentions,
} from '../mentions/write'
import { pushKey } from '../notifications/key'
import {
  nudgeMentioned,
  nudgeMessages,
  nudgeOwnChannels,
  nudgeThread,
  nudgeThreadsOf,
} from '../nudges'
import { markThreadDue, queueThread } from '../search/mark'
import {
  cutPage,
  type Db,
  findMessage,
  inChannel,
  lockChannel,
  ownMembership,
  selectMessages,
  takeNext,
  workspaceRole,
} from '../store'
import { addThreadMembers, joinAsReplier } from '../threads/members'

async function sentMessage(db: Db, ctx: RequestCtx, channelId: string, id: string, own = false) {
  const found = await findMessage(db, ctx, channelId, id)
  const [message, outside] = await Promise.all([
    toMessage(db, ctx, found),
    own ? [] : notInChannel(db, ctx, channelId, found.message.body),
  ])
  return { ...message, notInChannel: outside }
}

/** The original a new reply hangs from. A deleted one takes replies only if it already has some. */
async function threadRoot(tx: Db, ctx: RequestCtx, channelId: string, rootId: string) {
  const { message } = await findMessage(tx, ctx, channelId, rootId)
  if (message.rootId) ctx.conflict('A reply has no thread of its own', 'not_a_thread')
  if (message.deletedAt && !message.lastReplySeq)
    ctx.conflict('This message was deleted', 'message_deleted')
  return message
}

/**
 * A reply's place: the channel's next `rev`, shared with its original, and the next `seq` of the
 * thread. The channel's `lastSeq` stays, so nothing turns unread for people outside the thread.
 */
async function takeReply(tx: Db, ctx: RequestCtx, channelId: string, rootId: string) {
  const { rev } = await takeNext(tx, ctx, channelId, 'change')
  const [root] = await tx
    .update(messagingMessages)
    .set({
      rev,
      lastReplySeq: sql`${messagingMessages.lastReplySeq} + 1`,
      replyCount: sql`${messagingMessages.replyCount} + 1`,
      lastReplyAt: new Date(),
    })
    .where(and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, rootId)))
    .returning({ seq: messagingMessages.lastReplySeq })
  if (!root) ctx.notFound('Message not found')
  return { seq: root.seq, rev }
}

/** A few seconds on, so what is read at once notifies nobody. A failure is logged, not the sender's. */
function queuePush(ctx: RequestCtx, channelId: string, messageId: string): void {
  if (!pushKey(ctx.config)) return
  ctx.defer(() =>
    ctx.enqueue({ type: PUSH_MESSAGE_JOB, payload: { channelId, messageId } }, { delaySeconds: 4 })
  )
}

/** `created: false`: a retry, answered with the message the first try saved. */
export async function sendMessage(
  ctx: RequestCtx,
  { clientId, body, rootId, fileIds }: SendMessage
): Promise<{ message: SentMessage; created: boolean }> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const channelId = ctx.uuid('id')
  const own = isEchoConversation((await joinedChannel(ctx, channelId)).channel)
  // In the person's own conversation with Echo everything asks, and nothing is sent while it is off.
  if (own) await assertEchoOn(ctx)
  const echoOn = own || (mayAskEcho(body, rootId) && (await echoIsOn(ctx)))

  const sent = await transaction(ctx.db, async tx => {
    const channel = await lockChannel(tx, ctx, channelId)
    if (!channel.isMember) ctx.forbidden('Join this channel first', 'not_in_channel')

    const [saved] = await selectMessages(
      tx,
      ctx.tenantId,
      and(
        inChannel(ctx.tenantId, channelId),
        eq(messagingMessages.authorUserId, ctx.userId),
        eq(messagingMessages.clientId, clientId)
      )
    )
    if (saved) {
      const message = await sentMessage(tx, ctx, channelId, saved.message.id, own)
      return { message, created: false as const }
    }

    const root = rootId ? await threadRoot(tx, ctx, channelId, rootId) : null
    const { seq, rev } = root
      ? await takeReply(tx, ctx, channelId, root.id)
      : await takeNext(tx, ctx, channelId, 'send')
    const [row] = await tx
      .insert(messagingMessages)
      .values({
        tenantId: ctx.tenantId,
        channelId,
        authorUserId: ctx.userId,
        clientId,
        rootId: root?.id ?? null,
        seq,
        rev,
        body,
        // Never indexed, so never due.
        ...(own && { indexDueRev: null }),
      })
      .returning({ id: messagingMessages.id })
    if (!row) throw new Error('sendMessage: insert returned no row')
    if (!own) await markThreadDue(tx, ctx, channelId, root?.id ?? row.id, rev)
    if (fileIds?.length) await attachFiles(tx, ctx, channelId, row.id, fileIds)
    // Nobody else can be in an Echo conversation, so a name there reaches nobody.
    const mentions = own
      ? { reached: [], named: [] }
      : await addMentions(
          tx,
          ctx,
          { channel, messageId: row.id, rootId: root?.id ?? null, seq },
          body
        )
    if (root) {
      await joinAsReplier(tx, ctx, root, seq)
      await addThreadMembers(tx, ctx, channelId, root.id, mentions.named, seq - 1)
    } else {
      await tx
        .update(messagingChannelMembers)
        .set({ lastReadSeq: seq })
        .where(ownMembership(ctx.tenantId, ctx, channelId))
    }
    const asked =
      own ||
      (echoOn && (await asksEcho(tx, ctx, channelId, { body, rootId: root?.id ?? null, seq })))
    if (asked) {
      const thread = root?.id ?? row.id
      const place = await takeReply(tx, ctx, channelId, thread)
      const named = root ? [] : mentions.named
      await postThinking(tx, ctx, channelId, { rootId: thread, questionId: row.id, named }, place)
    }
    return {
      message: await sentMessage(tx, ctx, channelId, row.id, own),
      created: true as const,
      channel,
      mentions,
      asked,
    }
  })

  if (sent.created) {
    const root = sent.message.rootId
    if (!own) queueThread(ctx, channelId, root ?? sent.message.id)
    queuePush(ctx, channelId, sent.message.id)
    await nudgeMessages(ctx, sent.channel, { list: !root })
    nudgeMentioned(ctx, sent.mentions.reached)
    if (root || sent.asked) await nudgeThread(ctx, root ?? sent.message.id)
    // Only an Echo conversation asks with no text: files alone, which it cannot read.
    if (sent.asked && !body.trim())
      await endReply(ctx, channelId, sent.message.id, { kind: 'textOnly' })
    else if (sent.asked) ctx.defer(() => startEcho(ctx, channelId, sent.message.id))
  }
  if (sent.created && sent.asked && !body.trim())
    return {
      message: await sentMessage(ctx.db, ctx, channelId, sent.message.id, own),
      created: true,
    }
  return { message: sent.message, created: sent.created }
}

/** The author's own, while they are still in the channel. Nobody else, whatever their role. */
export async function editMessage(ctx: RequestCtx, { body }: EditMessage): Promise<SentMessage> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const channelId = ctx.uuid('id')
  await readableChannel(ctx, channelId)
  const messageId = ctx.uuid('messageId')

  const edited = await transaction(ctx.db, async tx => {
    const channel = await lockChannel(tx, ctx, channelId)
    const { message } = await findMessage(tx, ctx, channelId, messageId)
    if (message.authorUserId !== ctx.userId) ctx.forbidden('Only its author can edit a message')
    if (!channel.isMember) ctx.forbidden('Join this channel first', 'not_in_channel')
    if (message.deletedAt) ctx.conflict('This message was deleted', 'message_deleted')

    const { rev } = await takeNext(tx, ctx, channelId, 'change')
    await tx
      .update(messagingMessages)
      .set({ body, rev, editedAt: new Date() })
      .where(and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, messageId)))
    const { rootId, seq } = message
    await markThreadDue(tx, ctx, channelId, rootId ?? message.id, rev)
    const mentions = isEchoConversation(channel)
      ? { reached: [], lost: [], named: [] }
      : await editMentions(
          tx,
          ctx,
          { channel, messageId: message.id, rootId, seq },
          message.body,
          body
        )
    // Named in a thread: in it, unread from this reply, or from the start for its original.
    const joined =
      rootId || message.lastReplySeq
        ? await addThreadMembers(
            tx,
            ctx,
            channelId,
            rootId ?? message.id,
            mentions.named,
            rootId ? seq - 1 : 0
          )
        : []
    return {
      message: await sentMessage(tx, ctx, channelId, messageId, isEchoConversation(channel)),
      channel,
      mentions,
      joined,
      hasThread: message.lastReplySeq > 0,
    }
  })

  queueThread(ctx, channelId, edited.message.rootId ?? edited.message.id)
  await nudgeMessages(ctx, edited.channel)
  nudgeMentioned(ctx, [...edited.mentions.reached, ...edited.mentions.lost])
  // The Threads list shows the original; a reply changes it only for someone it brings in.
  if (edited.hasThread) await nudgeThread(ctx, messageId)
  else nudgeThreadsOf(ctx, edited.joined)
  return edited.message
}

/** Whose question this answer of Echo's is. */
async function askerOf(tx: Db, ctx: RequestCtx, channelId: string, questionId: string) {
  const { message } = await findMessage(tx, ctx, channelId, questionId)
  return message.authorUserId
}

/**
 * The author's own (for Echo's answer, the asker's), while in the channel; in a public channel, anyone's for an owner or admin of the
 * workspace, joined or not. Deleting what is already deleted changes nothing.
 */
export async function deleteMessage(ctx: RequestCtx): Promise<Message> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const channelId = ctx.uuid('id')
  await readableChannel(ctx, channelId)
  const messageId = ctx.uuid('messageId')

  const result = await transaction(ctx.db, async tx => {
    const channel = await lockChannel(tx, ctx, channelId)
    const found = await findMessage(tx, ctx, channelId, messageId)
    const { message } = found
    const role = await workspaceRole(tx, ctx)
    const moderates = channel.kind === 'public' && (role === 'owner' || role === 'admin')
    if (!moderates) {
      const owner = message.echoQuestionId
        ? await askerOf(tx, ctx, channelId, message.echoQuestionId)
        : message.authorUserId
      if (owner !== ctx.userId) ctx.forbidden('You cannot delete this message')
      if (!channel.isMember) ctx.forbidden('Join this channel first', 'not_in_channel')
    }
    if (message.deletedAt) return { message: await toMessage(tx, ctx, found), changed: false }

    const { rev } = await takeNext(tx, ctx, channelId, 'change')
    await tx
      .update(messagingMessages)
      .set({ body: '', rev, deletedAt: new Date(), echoSourceIds: null })
      .where(and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, messageId)))
    if (message.rootId) {
      // `lastReplySeq` stays: a place in a thread is never used twice.
      await tx
        .update(messagingMessages)
        .set({ rev, replyCount: sql`${messagingMessages.replyCount} - 1` })
        .where(and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, message.rootId)))
    }
    await tx
      .delete(messagingReactions)
      .where(
        and(
          eq(messagingReactions.tenantId, ctx.tenantId),
          eq(messagingReactions.messageId, message.id)
        )
      )
    await markThreadDue(tx, ctx, channelId, message.rootId ?? message.id, rev)
    const lost = await removeMentions(tx, ctx, channelId, message.id)
    const keys = await removeFiles(tx, ctx, message.id)
    return {
      message: await toMessage(tx, ctx, await findMessage(tx, ctx, channelId, messageId)),
      changed: true,
      channel,
      lost,
      keys,
      threadId: message.rootId ?? (message.lastReplySeq ? message.id : null),
    }
  })

  if (result.changed && result.channel) {
    queueThread(ctx, channelId, result.message.rootId ?? result.message.id)
    await deleteBytes(ctx, result.keys ?? [])
    await nudgeMessages(ctx, result.channel)
    nudgeMentioned(ctx, result.lost ?? [])
    if (result.threadId) await nudgeThread(ctx, result.threadId)
  }
  return result.message
}

/** A page of the channel's own messages: replies are read with their thread. */
export async function readMessages(ctx: RequestCtx, query: MessagePageQuery): Promise<MessagePage> {
  const channelId = ctx.uuid('id')
  // Its `lastRev` is read before the messages, so asking from it misses nothing.
  const { channel } = await readableChannel(ctx, channelId)
  const page = await cutPage(ctx, channelId, isNull(messagingMessages.rootId), query)
  return {
    items: await toMessages(ctx.db, ctx, page.found),
    hasOlder: page.hasOlder,
    hasNewer: page.hasNewer,
    rev: channel.lastRev,
  }
}

/** What was sent, edited or deleted after `since`, or `reset` when that is too much to replay. */
export async function readChanges(
  ctx: RequestCtx,
  { since }: MessageChangesQuery
): Promise<MessageChanges> {
  const channelId = ctx.uuid('id')
  const { channel } = await readableChannel(ctx, channelId)
  // Cleared since: what the tab holds is gone, and no row is left to say so.
  if (isEchoConversation(channel) && clearedBetween(since, channel.lastRev))
    return { items: [], rev: channel.lastRev, reset: true }
  const found = await selectMessages(
    ctx.db,
    ctx.tenantId,
    and(inChannel(ctx.tenantId, channelId), gt(messagingMessages.rev, since))
  )
    .orderBy(asc(messagingMessages.rev))
    .limit(MESSAGE_CHANGES_MAX + 1)
  const reset = found.length > MESSAGE_CHANGES_MAX
  return {
    items: reset ? [] : await toMessages(ctx.db, ctx, found),
    rev: channel.lastRev,
    reset,
  }
}

/** Forward only, and never past the newest message. Mentions up to there are read either way. */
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
  if (await readMentions(ctx, channelId, null, seq)) nudgeMentioned(ctx, [ctx.userId])
  else if (moved.length) nudgeOwnChannels(ctx)
}
