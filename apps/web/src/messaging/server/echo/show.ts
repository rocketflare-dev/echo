/**
 * The asker lets everyone in the conversation read an answer that was theirs alone. Only they may, and it
 * is not taken back: somebody may have read it.
 */

import { transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import type { Message } from '@rocketflare/shared/messages/index'
import { and, eq } from 'drizzle-orm'
import { messagingMessages } from '../../db/schema'
import { readableChannel } from '../access'
import { refuseClosedDirectMessage } from '../blocking/rules'
import { toMessage } from '../extras'
import { nudgeMessages } from '../nudges'
import { findMessage, inChannel, lockChannel, takeNext } from '../store'

export async function showAnswer(ctx: RequestCtx): Promise<Message> {
  const channelId = ctx.uuid('id')
  await readableChannel(ctx, channelId)
  const messageId = ctx.uuid('messageId')
  const m = messagingMessages
  const channel = await transaction(ctx.db, async tx => {
    const locked = await lockChannel(tx, ctx, channelId)
    // Showing it to the other person of a direct message is writing to them.
    await refuseClosedDirectMessage(tx, ctx, locked)
    const { message } = await findMessage(tx, ctx, channelId, messageId)
    // To anyone else, owners included, there is nothing here to show.
    if (message.privateToUserId !== ctx.userId || message.deletedAt)
      ctx.notFound('Message not found')
    if (message.echoState !== 'answered') ctx.conflict('Echo has not answered yet', 'not_answered')
    const { rev } = await takeNext(tx, ctx, channelId)
    await tx
      .update(m)
      .set({ privateToUserId: null, rev })
      .where(and(inChannel(ctx.tenantId, channelId), eq(m.id, messageId)))
    return locked
  })
  await nudgeMessages(ctx, channel)
  return toMessage(ctx.db, ctx, await findMessage(ctx.db, ctx, channelId, messageId))
}
