/**
 * What a person does with a channel's messages. Every function starts at `access.ts`, so the check
 * holds whatever route calls it.
 *
 * Every write locks the channel row first, then looks again at who is in the channel. So the writes
 * of one channel commit in `seq` and `rev` order, and someone removed while writing does not get it in.
 * All of them wait in one line, so the answer and the nudges are left until after the commit.
 */

import { rows, transaction } from '@rocketflare/kit-sdk/db'
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import type { PluginContext } from '@rocketflare/kit-sdk/types'
import type { MessageCard } from '@rocketflare/shared/cards/index'
import { GUEST_READS } from '@rocketflare/shared/guests/index'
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
import { and, asc, eq, gt, isNull, or, sql } from 'drizzle-orm'
import { assertEchoOn } from '../../../ask-echo/public'
import {
  type MessagingChannelRow,
  type MessagingMessageRow,
  messagingChannelMembers,
  messagingChannels,
  messagingEarlierAnswers,
  messagingMentions,
  messagingMessages,
  messagingReactions,
} from '../../db/schema'
import { belongsToWorkspace, joinedChannel, readableChannel } from '../access'
import { requireAddingTo } from '../apps/service'
import { refuseClosedDirectMessage } from '../blocking/rules'
import { limitGuest, requireMayUpload } from '../community/limits'
import { openToMembers } from '../community/open'
import { queueDecisionLook, queueFirstLook } from '../earlier-answers/queue'
import { isInThread, touchQuestionsAbout } from '../echo/about'
import { asksEcho, echoIsOn, mayAskEcho, postThinking } from '../echo/ask'
import { clearedBetween } from '../echo/clear'
import { isEchoConversation } from '../echo/conversation'
import { startEcho } from '../echo/job'
import { keepRecord } from '../echo/oversight'
import { endReply } from '../echo/reply'
import { toMessage, toMessages } from '../extras'
import {
  countReply,
  forgetMessage,
  noteEdit,
  queueReading,
  queueRereading,
  readingDue,
} from '../facts/note'
import { attachFiles, deleteBytes, removeFiles } from '../files/service'
import { hasGuest, isGuest, refuseGuest } from '../guests/rules'
import { nudgeWaitingIn } from '../home/waits'
import { addMentions, editMentions, notInChannel, removeMentions } from '../mentions/write'
import { forgetNoticed, noteNoticedEdit, queueNotice } from '../noticing/note'
import { nudgeNoticed } from '../noticing/nudge'
import { sendsNotifications } from '../notifications/key'
import {
  editOf,
  nudgeArrived,
  nudgeChanged,
  nudgeMentioned,
  nudgeMessages,
  nudgeOwnChannels,
} from '../nudges'
import { markThreadDue, queueThread } from '../search/mark'
import {
  cutPage,
  type Db,
  findMessage,
  inChannel,
  lockAndTake,
  lockChannel,
  ownMembership,
  selectMessages,
  takeNext,
  workspaceRole,
} from '../store'
import { addThreadMembers, joinAsReplier } from '../threads/members'

async function sentMessage(db: Db, ctx: PersonCtx, channelId: string, id: string, own = false) {
  const found = await findMessage(db, ctx, channelId, id)
  const [message, outside] = await Promise.all([
    toMessage(db, ctx, found),
    own ? [] : notInChannel(db, ctx, channelId, found.message.body),
  ])
  return { ...message, notInChannel: outside }
}

/**
 * The next `seq` of a thread, for a reply with this `rev`. The channel's `lastSeq` stays, so nothing turns
 * unread for people outside the thread. `due`: the thread is to be indexed again. `null`: it takes no reply.
 */
export async function takeReply(
  tx: Db,
  ctx: Pick<PersonCtx, 'tenantId'>,
  channelId: string,
  rootId: string,
  { rev, due }: { rev: number; due: boolean }
) {
  const m = messagingMessages
  const [root] = await tx
    .update(m)
    .set({
      rev,
      lastReplySeq: sql`${m.lastReplySeq} + 1`,
      replyCount: sql`${m.replyCount} + 1`,
      lastReplyAt: new Date(),
      ...(due && { indexDueRev: rev }),
    })
    .where(
      and(
        inChannel(ctx.tenantId, channelId),
        eq(m.id, rootId),
        isNull(m.rootId),
        // A deleted one takes replies only if it already has some.
        or(isNull(m.deletedAt), gt(m.lastReplySeq, 0))
      )
    )
    .returning()
  return root ?? null
}

/** Why `takeReply` found nothing to reply to. */
async function refuseReply(tx: Db, ctx: PersonCtx, channelId: string, rootId: string) {
  const { message } = await findMessage(tx, ctx, channelId, rootId)
  if (message.rootId) ctx.conflict('A reply has no thread of its own', 'not_a_thread')
  ctx.conflict('This message was deleted', 'message_deleted')
}

async function refuseUnallowedFiles(
  tx: Db,
  ctx: PersonCtx,
  channel: Pick<MessagingChannelRow, 'id' | 'isCommunity'>
) {
  const [membership] = await tx
    .select({ mayUpload: messagingChannelMembers.mayUpload })
    .from(messagingChannelMembers)
    .where(ownMembership(ctx.tenantId, ctx, channel.id))
  requireMayUpload(ctx, channel, membership)
}

/** Thrown to undo a send whose message an earlier try already saved. */
class AlreadySent extends Error {}

/** What an earlier try of the same send saved. */
async function savedMessage(db: Db, ctx: PersonCtx, channelId: string, clientId: string) {
  const [saved] = await selectMessages(
    db,
    ctx.tenantId,
    and(
      inChannel(ctx.tenantId, channelId),
      eq(messagingMessages.authorUserId, ctx.userId),
      eq(messagingMessages.clientId, clientId)
    )
  )
  return saved?.message
}

/** A few seconds on, so what is read at once notifies nobody. A failure is logged, not the sender's. */
export function queuePush(
  ctx: Pick<PersonCtx, 'config' | 'defer' | 'enqueue'>,
  channelId: string,
  messageId: string
): void {
  if (!sendsNotifications(ctx.config)) return
  ctx.defer(() =>
    ctx.enqueue({ type: PUSH_MESSAGE_JOB, payload: { channelId, messageId } }, { delaySeconds: 4 })
  )
}

interface SendOptions {
  /**
   * Another app writes it for the person (`../connected-apps/`): it asks Echo nothing, and is refused
   * where a guest reads.
   */
  fromApp?: boolean
  /** The connected app's name, as it is kept and shown. Never from a request: only `../connected-apps/` says it. */
  via?: string
  /** Drawn in place of the words. `body` is then `cardBody` of it. */
  card?: MessageCard
}

/** `created: false`: a retry, answered with the message the first try saved. */
export async function sendMessage(
  ctx: PersonCtx,
  channelId: string,
  { clientId, body, rootId, aboutId, fileIds, timeZone }: SendMessage,
  { fromApp = false, via, card }: SendOptions = {}
): Promise<{ message: SentMessage; created: boolean }> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const { channel: there } = await joinedChannel(ctx, channelId)
  await limitGuest(ctx, there, 'send')
  const own = isEchoConversation(there)
  // In the person's own conversation with Echo everything asks, and nothing is sent while it is off.
  // A guest asks nothing: their @echo is only words.
  if (own) {
    if (fromApp) ctx.badRequest('Everything here asks Echo, so ask it instead', 'ask_echo_instead')
    refuseGuest(ctx, 'Guests cannot ask Echo')
    await assertEchoOn(ctx)
  }
  const echoOn =
    own || (!fromApp && !isGuest(ctx) && mayAskEcho(body, rootId) && (await echoIsOn(ctx)))

  // As short as it can be: everyone else writing in the channel waits for it.
  const sent = await transaction(ctx.db, async tx => {
    const { channel, rev, ...next } = await lockAndTake(tx, ctx, channelId, rootId ?? null)
    await refuseClosedDirectMessage(tx, ctx, channel, async () => {
      if (await savedMessage(tx, ctx, channelId, clientId)) throw new AlreadySent()
    })
    // Under the lock everyone who joins waits for, so no guest slips in before it is saved.
    if (fromApp && (await hasGuest({ db: tx, tenantId: ctx.tenantId }, channelId)))
      ctx.forbidden(
        'A guest from outside the workspace reads this conversation, so write there yourself',
        GUEST_READS
      )
    const root = rootId ? await takeReply(tx, ctx, channelId, rootId, { rev, due: !own }) : null
    if (rootId && !root) {
      if (await savedMessage(tx, ctx, channelId, clientId)) throw new AlreadySent()
      await refuseReply(tx, ctx, channelId, rootId)
    }
    const seq = root ? root.lastReplySeq : next.seq
    const asked =
      own ||
      (echoOn && (await asksEcho(tx, ctx, channelId, { body, rootId: root?.id ?? null, seq })))
    const about = asked ? aboutId : undefined
    if (
      about &&
      !(root && (await isInThread(tx, ctx, channelId, { id: about, rootId: root.id })))
    ) {
      if (await savedMessage(tx, ctx, channelId, clientId)) throw new AlreadySent()
      ctx.conflict(
        'The message you asked about is not in this thread any more',
        'about_not_in_thread'
      )
    }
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
        viaApp: via ?? null,
        card: card ?? null,
        echoAboutId: about ?? null,
        byGuest: isGuest(ctx),
        // Echo's conversation is never indexed, so never due.
        indexDueRev: own ? null : root ? undefined : rev,
      })
      .onConflictDoNothing({
        target: [
          messagingMessages.tenantId,
          messagingMessages.channelId,
          messagingMessages.authorUserId,
          messagingMessages.clientId,
        ],
      })
      .returning({ id: messagingMessages.id })
    if (!row) throw new AlreadySent()
    if (own)
      await keepRecord(tx, ctx.tenantId, 'question', {
        userId: ctx.userId,
        threadId: root?.id ?? row.id,
        messageId: row.id,
        questionId: row.id,
        body,
      })
    if (fileIds?.length) {
      // Uploaded while allowed, the permission may have been taken back since.
      if (channel.isCommunity && isGuest(ctx)) await refuseUnallowedFiles(tx, ctx, channel)
      await attachFiles(tx, ctx, channelId, row.id, fileIds)
    }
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
    }
    if (asked) {
      const thread = root?.id ?? row.id
      const { rev: replyRev } = await takeNext(tx, ctx, channelId)
      const place = await takeReply(tx, ctx, channelId, thread, { rev: replyRev, due: false })
      if (!place) throw new Error('sendMessage: the thread asked in takes no reply')
      const named = root ? [] : mentions.named
      await postThinking(
        tx,
        ctx,
        channelId,
        { rootId: thread, questionId: row.id, named },
        { seq: place.lastReplySeq, rev: replyRev }
      )
    }
    const reading = readingDue(
      root ? await countReply(tx, ctx, channel, root.id, seq) : next.unreadFacts
    )
    return {
      id: row.id,
      rootId: root?.id ?? null,
      seq,
      rev,
      channel,
      mentions,
      asked,
      reading,
      noticing: readingDue(next.unreadNotices),
    }
  }).catch(err => {
    if (err instanceof AlreadySent) return null
    throw err
  })

  if (!sent) {
    const saved = await savedMessage(ctx.db, ctx, channelId, clientId)
    if (!saved) ctx.notFound('Message not found')
    return {
      message: await sentMessage(ctx.db, ctx, channelId, saved.id, own),
      created: false,
    }
  }

  const thread = sent.rootId ?? sent.id
  queueReading(ctx, { channelId, rootId: sent.rootId }, sent.reading)
  queueNotice(ctx, { channelId, rootId: sent.rootId }, sent.noticing)
  if (!own) queueThread(ctx, channelId, thread)
  queuePush(ctx, channelId, sent.id)
  queueFirstLook(ctx, { ...sent, body, fromApp })
  nudgeMentioned(ctx, sent.mentions.reached)
  // Only an Echo conversation asks with no text: files alone, which it cannot read.
  if (sent.asked && !body.trim()) await endReply(ctx, channelId, sent.id, { kind: 'textOnly' })
  else if (sent.asked)
    ctx.defer(() =>
      startEcho(ctx, {
        channelId,
        messageId: sent.id,
        ...(rootId && { rootId }),
        ...(timeZone && { timeZone }),
      })
    )
  // Built after the commit: nobody waits in line for this answer.
  const answer = sentMessage(ctx.db, ctx, channelId, sent.id, own)
  ctx.defer(() =>
    sent.rootId
      ? nudgeMessages(ctx, sent.channel)
      : nudgeArrived(ctx, sent.channel, { ...sent, authorId: ctx.userId }, answer)
  )
  return { message: await answer, created: true }
}

/** The author's own, while they are still in the channel. Nobody else, whatever their role. */
export async function editMessage(ctx: RequestCtx, { body }: EditMessage): Promise<SentMessage> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const channelId = ctx.uuid('id')
  await limitGuest(ctx, (await readableChannel(ctx, channelId)).channel, 'change')
  const messageId = ctx.uuid('messageId')

  const edited = await transaction(ctx.db, async tx => {
    const channel = await lockChannel(tx, ctx, channelId)
    const { message } = await findMessage(tx, ctx, channelId, messageId)
    if (message.authorUserId !== ctx.userId) ctx.forbidden('Only its author can edit a message')
    if (!channel.isMember) ctx.forbidden('Join this channel first', 'not_in_channel')
    await refuseClosedDirectMessage(tx, ctx, channel)
    if (message.deletedAt) ctx.conflict('This message was deleted', 'message_deleted')
    // Its `body` would say one thing and the card another.
    if (message.card) ctx.conflict('A message with a card cannot be edited', 'card_fixed')

    const { rev } = await takeNext(tx, ctx, channelId)
    await tx
      .update(messagingMessages)
      .set({ body, rev, editedAt: new Date() })
      .where(and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, messageId)))
    const touched = await touchQuestionsAbout(tx, ctx, channelId, message.id, rev)
    const { rootId, seq } = message
    if (isEchoConversation(channel) && body !== message.body)
      await keepRecord(tx, ctx.tenantId, 'edit', {
        userId: ctx.userId,
        threadId: rootId ?? message.id,
        messageId: message.id,
        questionId: message.id,
        body,
      })
    await markThreadDue(tx, ctx, channelId, rootId ?? message.id, rev)
    const reread = body !== message.body && (await noteEdit(tx, ctx, channel, message.id, rev))
    const noticed = body !== message.body ? await noteNoticedEdit(tx, ctx, message) : null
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
    if (rootId || message.lastReplySeq)
      await addThreadMembers(
        tx,
        ctx,
        channelId,
        rootId ?? message.id,
        mentions.named,
        rootId ? seq - 1 : 0
      )
    return { channel, mentions, rootId, reread, noticed, rev, touched }
  })

  queueThread(ctx, channelId, edited.rootId ?? messageId)
  if (edited.reread) queueRereading(ctx, channelId, messageId, edited.rootId)
  const { noticed } = edited
  for (const place of noticed?.again ?? []) queueNotice(ctx, place, 'pause')
  if (noticed) {
    ctx.defer(() => nudgeNoticed(ctx, edited.channel, noticed))
    queueDecisionLook(ctx, { channel: edited.channel, id: messageId, body })
  }
  const { channel, rev } = edited
  const answer = sentMessage(ctx.db, ctx, channelId, messageId, isEchoConversation(channel))
  // Questions that show its words changed with it, so then it is not all there is to say.
  ctx.defer(() => nudgeChanged(ctx, channel, rev, editOf, edited.touched ? undefined : answer))
  nudgeMentioned(ctx, [...edited.mentions.reached, ...edited.mentions.lost])
  return answer
}

/** Whose question this answer of Echo's is. */
async function askerOf(tx: Db, ctx: RequestCtx, channelId: string, questionId: string) {
  const { message } = await findMessage(tx, ctx, channelId, questionId)
  return message.authorUserId
}

/**
 * The author's own (for Echo's answer, the asker's), while in the channel; in a public or community channel, anyone's for an owner or admin of the
 * workspace, joined or not. Deleting what is already deleted changes nothing.
 */
export async function deleteMessage(ctx: RequestCtx): Promise<Message> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const channelId = ctx.uuid('id')
  await readableChannel(ctx, channelId)
  const messageId = ctx.uuid('messageId')

  const deleted = await transaction(ctx.db, async tx => {
    const channel = await lockChannel(tx, ctx, channelId)
    const { message } = await findMessage(tx, ctx, channelId, messageId)
    const role = await workspaceRole(tx, ctx)
    const moderates = openToMembers(channel) && (role === 'owner' || role === 'admin')
    // What an app posted: whoever may take the app out of the channel too.
    if (!moderates && message.appId) await requireAddingTo({ ...ctx, db: tx }, channelId)
    else if (!moderates) {
      const owner = message.echoQuestionId
        ? await askerOf(tx, ctx, channelId, message.echoQuestionId)
        : message.authorUserId
      if (owner !== ctx.userId) ctx.forbidden('You cannot delete this message')
      if (!channel.isMember) ctx.forbidden('Join this channel first', 'not_in_channel')
    }
    return eraseMessage(tx, ctx, channel, message)
  })

  if (deleted) await afterErase(ctx, deleted)
  return toMessage(ctx.db, ctx, await findMessage(ctx.db, ctx, channelId, messageId))
}

/** What deleting needs, with no person: a request has it, and so does an app's (`../apps/`). */
export type Eraser = PluginContext &
  Pick<RequestCtx, 'tenantId' | 'realtime' | 'nudge' | 'defer' | 'enqueue' | 'storage' | 'notFound'>

/** The deleting itself, under the channel's lock: whoever calls has decided they may. */
async function eraseMessage(
  tx: Db,
  ctx: Eraser,
  channel: Pick<MessagingChannelRow, 'id' | 'kind' | 'isCommunity'>,
  message: MessagingMessageRow
) {
  if (message.deletedAt) return null
  const channelId = channel.id
  const { rev } = await takeNext(tx, ctx, channelId)
  await tx
    .update(messagingMessages)
    .set({
      body: '',
      rev,
      deletedAt: new Date(),
      echoSourceIds: null,
      echoAboutId: null,
      echoAsk: null,
      echoServices: null,
      echoApps: null,
      echoSpent: null,
      card: null,
      // The app may use its name for it again.
      appKey: null,
    })
    .where(and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, message.id)))
  // What a model wrote from it goes too.
  await tx
    .update(messagingEarlierAnswers)
    .set({ answerWords: null })
    .where(
      and(
        eq(messagingEarlierAnswers.tenantId, ctx.tenantId),
        eq(messagingEarlierAnswers.answerMessageId, message.id)
      )
    )
  await touchQuestionsAbout(tx, ctx, channelId, message.id, rev)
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
  const reread = await forgetMessage(tx, ctx, channel, message.id, rev)
  const noticed = await forgetNoticed(tx, ctx, message)
  const lost = await removeMentions(tx, ctx, channelId, message.id)
  const keys = await removeFiles(tx, ctx, message.id)
  return {
    channel,
    lost,
    keys,
    rootId: message.rootId,
    messageId: message.id,
    reread,
    noticed,
    waited: message.card?.waiting === true,
  }
}

export type Erased = NonNullable<Awaited<ReturnType<typeof eraseMessage>>>

/** After the commit: the index, the stored files and the open tabs. */
export async function afterErase(ctx: Eraser, erased: Erased): Promise<void> {
  queueThread(ctx, erased.channel.id, erased.rootId ?? erased.messageId)
  if (erased.reread) {
    queueRereading(ctx, erased.channel.id, erased.messageId, erased.rootId)
    ctx.nudge('knowledge')
  }
  await deleteBytes(ctx, erased.keys)
  ctx.defer(() => nudgeNoticed(ctx, erased.channel, erased.noticed))
  if (erased.waited) ctx.defer(() => nudgeWaitingIn(ctx, [erased.channel.id]))
  ctx.defer(() => nudgeMessages(ctx, erased.channel))
  nudgeMentioned(ctx, erased.lost)
}

/**
 * With no membership check, in a private conversation too, for the callers something else allows:
 * `../reports/`, by the report, in the transaction that settles it and then `afterErase`;
 * `../earlier-answers/`, for the asker's own; `../apps/`, for an app's own; and `../delete-account/`, for what is the person's own. `null`: it is gone already.
 */
export async function eraseReportedMessage(
  tx: Db,
  ctx: Eraser,
  channelId: string,
  messageId: string
): Promise<Erased | null> {
  const [channel] = await tx
    .select({
      id: messagingChannels.id,
      kind: messagingChannels.kind,
      isCommunity: messagingChannels.isCommunity,
    })
    .from(messagingChannels)
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channelId)))
    .for('no key update')
  if (!channel) return null
  const [found] = await selectMessages(
    tx,
    ctx.tenantId,
    and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, messageId))
  )
  return found ? eraseMessage(tx, ctx, channel, found.message) : null
}

/** A page of the channel's own messages: replies are read with their thread. */
export async function readMessages(
  ctx: PersonCtx,
  channelId: string,
  query: MessagePageQuery
): Promise<MessagePage> {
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
  ctx.guard('read', MESSAGING_CHANNEL_SUBJECT)
  const channelId = ctx.uuid('id')
  const c = messagingChannels
  const mine = messagingChannelMembers
  const named = messagingMentions
  // One statement, the check included: every reader of a busy channel sends this every few seconds.
  const [read] = rows<{ seq: string; moved: boolean; mentioned: boolean }>(
    await ctx.db.execute(sql`
      with place as (
        select least(${upTo}::bigint, ${c.lastSeq}) as seq
        from ${c}
        inner join ${tenantUsers} on ${and(eq(tenantUsers.tenantId, c.tenantId), eq(tenantUsers.userId, ctx.userId), belongsToWorkspace)}
        inner join ${mine} on ${and(eq(mine.tenantId, c.tenantId), eq(mine.channelId, c.id), eq(mine.userId, ctx.userId))}
        where ${and(eq(c.tenantId, ctx.tenantId), eq(c.id, channelId))}
      ), moved as (
        update ${mine} set last_read_seq = place.seq from place
        where ${ownMembership(ctx.tenantId, ctx, channelId)} and ${mine.lastReadSeq} < place.seq
        returning 1
      ), mentioned as (
        update ${named} set read_at = now() from place
        where ${and(eq(named.tenantId, ctx.tenantId), eq(named.userId, ctx.userId), eq(named.channelId, channelId), isNull(named.readAt), isNull(named.rootId))}
          and ${named.seq} <= place.seq
        returning 1
      )
      select place.seq, exists (select 1 from moved) as moved,
        exists (select 1 from mentioned) as mentioned
      from place`)
  )
  if (!read) {
    // Not in it: this says why, as everywhere else.
    await joinedChannel(ctx, channelId)
    return
  }
  if (read.mentioned) nudgeMentioned(ctx, [ctx.userId])
  else if (read.moved) nudgeOwnChannels(ctx, { channelId, seq: Number(read.seq) })
}
