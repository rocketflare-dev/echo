/**
 * Ending a `thinking` reply, once: with the answer, or with a sentence saying why there is none.
 * It runs where there is no request (the job, the settled run, the sweep), so every check of what
 * the asker may still read is made here, under the channel's lock.
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import { nudgeEntity } from '@rocketflare/kit-sdk/events'
import { stepRealtime } from '@rocketflare/kit-sdk/realtime-step'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import type { PluginContext } from '@rocketflare/kit-sdk/types'
import type { EchoOutput } from '@rocketflare/shared/at-echo/index'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { messagingChannelMembers, messagingChannels, messagingMessages } from '../../db/schema'
import { belongsToWorkspace } from '../access'
import { type Nudger, nudgeMessages, nudgeThread } from '../nudges'
import { type Db, inChannel } from '../store'
import { echoIsOn } from './ask'

export type ReplyContext = Pick<PluginContext, 'db' | 'platform'> & { tenantId: string }

export const ECHO_SAYS = {
  failed: 'Echo could not answer this. Ask again in a moment.',
  off: 'Echo is turned off in this workspace.',
  unreadable: 'Echo did not answer: the question can no longer be read.',
  limit:
    'Echo has reached today’s spending limit for this workspace, so it cannot answer. Ask again tomorrow (the limit starts again at midnight UTC).',
} as const

export type Outcome = { kind: 'answer'; answer: EchoOutput } | { kind: keyof typeof ECHO_SAYS }

export interface Ended {
  id: string
  state: 'answered' | 'failed' | 'limit'
}

/** The question, when it is still there and its asker may still read where it was asked. */
export async function readableQuestion(
  db: Db,
  tenantId: string,
  channel: { id: string; kind: string },
  questionId: string
) {
  const m = messagingMessages
  const [question] = await db
    .select({ askerId: m.authorUserId })
    .from(m)
    .where(and(inChannel(tenantId, channel.id), eq(m.id, questionId), isNull(m.deletedAt)))
  const askerId = question?.askerId
  if (!askerId) return null
  const [person] = await db
    .select({ userId: tenantUsers.userId })
    .from(tenantUsers)
    .where(
      and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, askerId), belongsToWorkspace)
    )
  if (!person) return null
  if (channel.kind === 'public') return { askerId }
  const member = messagingChannelMembers
  // Locked: a removal waits for the answer to be written, or the answer for the removal.
  const [inIt] = await db
    .select({ userId: member.userId })
    .from(member)
    .where(
      and(
        eq(member.tenantId, tenantId),
        eq(member.channelId, channel.id),
        eq(member.userId, askerId)
      )
    )
    .for('share')
  return inIt ? { askerId } : null
}

/**
 * Those of the answer's sources still there, in a public channel or this conversation, and not
 * Echo's own. The asker reads all of both: `readableQuestion` has just said so of this one.
 */
async function keptSources(db: Db, tenantId: string, channelId: string, ids: string[]) {
  if (!ids.length) return []
  const m = messagingMessages
  const found = await db
    .select({ id: m.id })
    .from(m)
    .innerJoin(
      messagingChannels,
      and(eq(messagingChannels.tenantId, m.tenantId), eq(messagingChannels.id, m.channelId))
    )
    .where(
      and(
        eq(m.tenantId, tenantId),
        inArray(m.id, ids),
        isNull(m.deletedAt),
        isNull(m.echoState),
        or(eq(messagingChannels.kind, 'public'), eq(messagingChannels.id, channelId))
      )
    )
  const kept = new Set(found.map(row => row.id))
  return ids.filter(id => kept.has(id))
}

/** `null`: there was no reply left to end (already ended, deleted, or never asked). */
export async function endReply(
  ctx: ReplyContext,
  channelId: string,
  questionId: string,
  outcome: Outcome
): Promise<Ended | null> {
  const { tenantId } = ctx
  const on = outcome.kind === 'answer' ? await echoIsOn(ctx) : true
  const ended = await transaction(ctx.db, async tx => {
    const [channel] = await tx
      .select({ id: messagingChannels.id, kind: messagingChannels.kind })
      .from(messagingChannels)
      .where(and(eq(messagingChannels.tenantId, tenantId), eq(messagingChannels.id, channelId)))
      .for('no key update')
    if (!channel) return null
    const m = messagingMessages
    const [reply] = await tx
      .select({ id: m.id, rootId: m.rootId })
      .from(m)
      .where(
        and(
          inChannel(tenantId, channelId),
          eq(m.echoQuestionId, questionId),
          eq(m.echoState, 'thinking'),
          isNull(m.deletedAt)
        )
      )
    if (!reply) return null

    let kind = outcome.kind
    let sourceIds: string[] = []
    let text = ''
    if (outcome.kind === 'answer') {
      if (!on) kind = 'off'
      else if (!(await readableQuestion(tx, tenantId, channel, questionId))) kind = 'unreadable'
      else {
        text = outcome.answer.text.slice(0, MESSAGE_BODY_MAX)
        if (outcome.answer.found)
          sourceIds = await keptSources(tx, tenantId, channelId, outcome.answer.sourceIds)
      }
    }
    const state = kind === 'answer' ? 'answered' : kind === 'limit' ? 'limit' : 'failed'
    const [next] = await tx
      .update(messagingChannels)
      .set({ lastRev: sql`${messagingChannels.lastRev} + 1` })
      .where(and(eq(messagingChannels.tenantId, tenantId), eq(messagingChannels.id, channelId)))
      .returning({ rev: messagingChannels.lastRev })
    if (!next) return null
    const { rev } = next
    await tx
      .update(m)
      .set({
        body: kind === 'answer' ? text : ECHO_SAYS[kind],
        echoState: state,
        echoSourceIds: sourceIds,
        rev,
      })
      .where(and(inChannel(tenantId, channelId), eq(m.id, reply.id)))
    return { id: reply.id, rootId: reply.rootId, state, channel } as const
  })
  if (!ended) return null

  const step = stepRealtime(ctx.platform.realtime)
  const nudger: Nudger = {
    db: ctx.db,
    tenantId,
    realtime: step.realtime,
    nudge: entity => nudgeEntity(step.realtime, tenantId, entity),
  }
  await nudgeMessages(nudger, ended.channel)
  if (ended.rootId) await nudgeThread(nudger, ended.rootId)
  await step.settle()
  return { id: ended.id, state: ended.state }
}
