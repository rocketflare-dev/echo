/**
 * The asker stops Echo's work on their question. The reply ends first, so whatever the run still does has
 * nowhere to go; then the run is cancelled, which also ends a model call on its way. A tool that is already
 * running in a connected service may still finish there.
 */

import { ACTIVE_RUN_STATUSES } from '@rocketflare/kit-contracts/registry/agents'
import { allTables } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { ECHO_AGENT } from '@rocketflare/shared/at-echo/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { and, eq, inArray } from 'drizzle-orm'
import { messagingMessages } from '../../db/schema'
import { readableChannel } from '../access'
import { toMessage } from '../extras'
import { findMessage, inChannel } from '../store'
import { endReply } from './reply'

export async function stopEcho(ctx: RequestCtx): Promise<Message> {
  const channelId = ctx.uuid('id')
  await readableChannel(ctx, channelId)
  const messageId = ctx.uuid('messageId')
  const { message } = await findMessage(ctx.db, ctx, channelId, messageId)
  const questionId = message.echoQuestionId
  const m = messagingMessages
  const [question] = questionId
    ? await ctx.db
        .select({ askerId: m.authorUserId })
        .from(m)
        .where(and(inChannel(ctx.tenantId, channelId), eq(m.id, questionId)))
    : []
  // Its asker's alone: to anyone else, owners included, there is nothing here to stop.
  if (!questionId || question?.askerId !== ctx.userId) ctx.notFound('Message not found')
  // Already ended is what they wanted: they get it as it is.
  await endReply(ctx, channelId, questionId as string, { kind: 'stopped' })

  const { agentRuns: runs } = allTables(ctx.db)
  const going = await ctx.db
    .select({ id: runs.id })
    .from(runs)
    .where(
      and(
        eq(runs.tenantId, ctx.tenantId),
        eq(runs.agentKey, ECHO_AGENT),
        eq(runs.concurrencyKey, questionId as string),
        inArray(runs.status, [...ACTIVE_RUN_STATUSES])
      )
    )
  for (const { id } of going)
    await ctx
      .cancelAgentRun(id)
      .catch(err =>
        ctx.logger.warn({ err, runId: id }, 'messaging: a stopped run was not cancelled')
      )
  return toMessage(ctx.db, ctx, await findMessage(ctx.db, ctx, channelId, messageId))
}
