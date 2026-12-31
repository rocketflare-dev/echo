/** Emoji on a message. People in the channel react; whoever can read it sees who did. */
import { transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import { nameInToken } from '@rocketflare/shared/custom-emoji/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import {
  EMOJI_UNKNOWN,
  REACTIONS_PER_MESSAGE_MAX,
  type ReactionPeopleResponse,
  type SetReaction,
} from '@rocketflare/shared/reactions/index'
import { and, asc, eq, sql } from 'drizzle-orm'
import { messagingMessages, messagingReactions } from '../../db/schema'
import { readableChannel } from '../access'
import { refuseClosedDirectMessage } from '../blocking/rules'
import { limitGuest } from '../community/limits'
import { hasEmoji } from '../custom-emoji/names'
import { toMessage } from '../extras'
import { nudgeChanged } from '../nudges'
import { findMessage, inChannel, lockChannel, takeNext } from '../store'

const ofMessage = (tenantId: string, messageId: string) =>
  and(eq(messagingReactions.tenantId, tenantId), eq(messagingReactions.messageId, messageId))

/** Setting what is already so changes nothing: no new `rev`, nobody told. */
export async function setReaction(ctx: RequestCtx, { emoji, on }: SetReaction): Promise<Message> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const channelId = ctx.uuid('id')
  await limitGuest(ctx, (await readableChannel(ctx, channelId)).channel, 'change')
  const messageId = ctx.uuid('messageId')

  const result = await transaction(ctx.db, async tx => {
    const channel = await lockChannel(tx, ctx, channelId)
    if (!channel.isMember) ctx.forbidden('Join this channel first', 'not_in_channel')
    await refuseClosedDirectMessage(tx, ctx, channel)
    const found = await findMessage(tx, ctx, channelId, messageId)
    if (found.message.deletedAt) ctx.conflict('This message was deleted', 'message_deleted')

    const r = messagingReactions
    let changed: boolean
    if (on) {
      // Only adding asks: one's own is taken back whether the workspace still has the emoji or not.
      const own = nameInToken(emoji)
      if (own && !(await hasEmoji(tx, ctx, own)))
        ctx.conflict('This workspace does not have that emoji', EMOJI_UNKNOWN)
      const used = await tx
        .selectDistinct({ emoji: r.emoji })
        .from(r)
        .where(ofMessage(ctx.tenantId, messageId))
      if (used.length >= REACTIONS_PER_MESSAGE_MAX && !used.some(u => u.emoji === emoji))
        ctx.conflict('This message has as many different reactions as it can', 'too_many_reactions')
      const added = await tx
        .insert(r)
        .values({
          tenantId: ctx.tenantId,
          channelId,
          messageId,
          userId: ctx.userId,
          emoji,
          // The order emoji were first used; `now()` is when the transaction began, before the lock.
          createdAt: sql`clock_timestamp()`,
        })
        .onConflictDoNothing()
        .returning({ userId: r.userId })
      changed = added.length > 0
    } else {
      const removed = await tx
        .delete(r)
        .where(
          and(ofMessage(ctx.tenantId, messageId), eq(r.userId, ctx.userId), eq(r.emoji, emoji))
        )
        .returning({ userId: r.userId })
      changed = removed.length > 0
    }
    if (!changed) return null

    const { rev } = await takeNext(tx, ctx, channelId)
    await tx
      .update(messagingMessages)
      .set({ rev })
      .where(and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, messageId)))
    return { channel, rev }
  })

  // Built after the commit: nobody waits in line for this answer.
  const answer = findMessage(ctx.db, ctx, channelId, messageId).then(found =>
    toMessage(ctx.db, ctx, found)
  )
  if (result)
    ctx.defer(() =>
      nudgeChanged(
        ctx,
        result.channel,
        result.rev,
        ({ reactions }) => ({ reacted: { by: ctx.userId, emoji, on, all: reactions } }),
        answer
      )
    )
  return answer
}

/** Everyone behind each emoji, in the order they reacted. */
export async function listReactionPeople(
  ctx: RequestCtx
): Promise<ReactionPeopleResponse['items']> {
  const channelId = ctx.uuid('id')
  await readableChannel(ctx, channelId)
  const messageId = ctx.uuid('messageId')
  await findMessage(ctx.db, ctx, channelId, messageId)
  const rows = await ctx.db
    .select({
      emoji: messagingReactions.emoji,
      person: { id: users.id, name: users.name, avatarUrl: users.avatarUrl },
    })
    .from(messagingReactions)
    .innerJoin(users, eq(users.id, messagingReactions.userId))
    .where(ofMessage(ctx.tenantId, messageId))
    .orderBy(asc(messagingReactions.createdAt), asc(messagingReactions.userId))
  const byEmoji = new Map<string, ReactionPeopleResponse['items'][number]['people']>()
  for (const { emoji, person } of rows) {
    const people = byEmoji.get(emoji)
    if (people) people.push(person)
    else byEmoji.set(emoji, [person])
  }
  return [...byEmoji].map(([emoji, people]) => ({ emoji, people }))
}
