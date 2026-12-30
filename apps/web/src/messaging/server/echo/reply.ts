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
import { and, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm'
import { messagingChannelMembers, messagingChannels, messagingMessages } from '../../db/schema'
import { belongsToWorkspace } from '../access'
import { hasGuest, readsPublicChannels } from '../guests/rules'
import { type Nudger, nudgeMessages } from '../nudges'
import { readableBy, type Searcher } from '../search/readable'
import { type Db, inChannel } from '../store'
import { echoIsOn } from './ask'
import { askedReach, echoPersonOf, isEchoConversation } from './conversation'
import { documentReach, openDocuments } from './documents'
import { keepRecord } from './oversight'

export type ReplyContext = Pick<PluginContext, 'db' | 'platform'> & { tenantId: string }

export const ECHO_SAYS = {
  failed: 'Echo could not answer this. Ask again in a moment.',
  off: 'Echo is turned off in this workspace.',
  unreadable: 'Echo did not answer: the question can no longer be read.',
  stopped: 'Stopped before Echo finished.',
  textOnly: 'Echo reads text only. Write your question as a message.',
  limit:
    'Echo has reached today’s spending limit for this workspace, so it cannot answer. Ask again tomorrow (the limit starts again at midnight UTC).',
} as const

export type Outcome =
  /** `apps`: those whose words the run had read. */
  { kind: 'answer'; answer: EchoOutput; apps?: string[] } | { kind: keyof typeof ECHO_SAYS }

export interface Ended {
  id: string
  state: 'answered' | 'failed' | 'limit'
}

/**
 * The question, when it is still there and its asker may still read where it was asked. A guest's is
 * never one: they do not ask Echo.
 */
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
      and(
        eq(tenantUsers.tenantId, tenantId),
        eq(tenantUsers.userId, askerId),
        belongsToWorkspace,
        readsPublicChannels
      )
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
 * Those of the answer's sources still there and in the question's reach (`askedReach`), and not
 * Echo's own, with the Knowledge base documents still in its reach (`documentReach`). `lost`: a message is
 * still there and the asker can no longer read it. `closed`: a document is still there and out of reach.
 * `alone`: the answer was made for a guest to read, from that conversation and no document.
 */
async function keptSources(
  db: Db,
  asker: { tenantId: string; userId: string },
  channelId: string,
  own: boolean,
  ids: string[],
  alone: boolean
) {
  if (!ids.length) return { kept: [], lost: false, closed: false }
  const reader = { db, ...asker } as Searcher
  const m = messagingMessages
  const read = (where: SQL | undefined) =>
    db
      .select({ id: m.id })
      .from(m)
      .innerJoin(
        messagingChannels,
        and(eq(messagingChannels.tenantId, m.tenantId), eq(messagingChannels.id, m.channelId))
      )
      .where(and(eq(m.tenantId, asker.tenantId), inArray(m.id, ids), isNull(m.deletedAt), where))
  const [documents, inReach, readable] = await Promise.all([
    alone
      ? { open: [], closed: false }
      : openDocuments(db, await documentReach(reader, own, channelId), ids),
    read(and(readableBy(reader), askedReach(reader, channelId, alone), isNull(m.echoState))),
    read(readableBy(reader)),
  ])
  const found = new Set([...inReach, ...documents.open].map(row => row.id))
  const there = await read(undefined)
  return {
    kept: ids.filter(id => found.has(id)),
    lost: there.length > readable.length,
    closed: documents.closed,
  }
}

/** Tells open tabs, from where there is no request. */
export async function nudgeFromRun(
  { db, tenantId, platform }: ReplyContext,
  channel: Parameters<typeof nudgeMessages>[1]
): Promise<void> {
  const step = stepRealtime(platform.realtime)
  const nudger: Nudger = {
    db,
    tenantId,
    realtime: step.realtime,
    nudge: entity => nudgeEntity(step.realtime, tenantId, entity),
  }
  await nudgeMessages(nudger, channel)
  await step.settle()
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
      .select({
        id: messagingChannels.id,
        kind: messagingChannels.kind,
        isCommunity: messagingChannels.isCommunity,
        dmKey: messagingChannels.dmKey,
      })
      .from(messagingChannels)
      .where(and(eq(messagingChannels.tenantId, tenantId), eq(messagingChannels.id, channelId)))
      .for('no key update')
    if (!channel) return null
    const m = messagingMessages
    const [reply] = await tx
      .select({ id: m.id, rootId: m.rootId, privateToUserId: m.privateToUserId })
      .from(m)
      .where(
        and(
          inChannel(tenantId, channelId),
          eq(m.echoQuestionId, questionId),
          inArray(m.echoState, ['thinking', 'asking']),
          isNull(m.deletedAt)
        )
      )
    if (!reply) return null

    let kind = outcome.kind
    let sourceIds: string[] = []
    let text = ''
    let services: string[] = []
    let apps: string[] = []
    // It is the asker's while it asks them something, and stays so if it ends with no answer. An answer
    // says for itself. In their own conversation nobody else reads it.
    let privateToUserId = isEchoConversation(channel) ? null : reply.privateToUserId
    if (outcome.kind === 'answer') {
      const question = on && (await readableQuestion(tx, tenantId, channel, questionId))
      if (!on) kind = 'off'
      else if (!question) kind = 'unreadable'
      else {
        const { answer } = outcome
        const alone = answer.withGuest === true
        // Asked for under the channel's lock, which letting somebody in takes too. A guest who came
        // while Echo thought must not read what it drew from elsewhere: the answer is the asker's.
        const guestCame =
          !alone &&
          !isEchoConversation(channel) &&
          (await hasGuest({ db: tx, tenantId }, channelId))
        const sources = answer.found
          ? await keptSources(
              tx,
              { tenantId, userId: question.askerId },
              channelId,
              isEchoConversation(channel),
              answer.sourceIds,
              alone
            )
          : { kept: [], lost: false, closed: false }
        // Asked in their own conversation it may quote a private one they have since left.
        // And a document may have been closed to its readers since it was read.
        if (sources.closed || (sources.lost && isEchoConversation(channel))) kind = 'unreadable'
        else {
          text = answer.text.slice(0, MESSAGE_BODY_MAX)
          // Found again for each reader, as sources are: one that is gone or wrong is no longer named.
          sourceIds = [...sources.kept, ...(answer.keptIds ?? [])]
          services = answer.services
          apps = outcome.apps ?? []
          privateToUserId =
            (answer.private || guestCame) && !isEchoConversation(channel) ? question.askerId : null
        }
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
    const body = kind === 'answer' ? text : ECHO_SAYS[kind]
    await tx
      .update(m)
      .set({
        body,
        echoState: state,
        echoSourceIds: sourceIds,
        echoServices: services.length ? services : null,
        echoApps: apps.length ? apps : null,
        echoAsk: null,
        privateToUserId,
        rev,
      })
      .where(and(inChannel(tenantId, channelId), eq(m.id, reply.id)))
    const asker = echoPersonOf(channel)
    if (asker)
      await keepRecord(tx, tenantId, 'answer', {
        userId: asker,
        threadId: reply.rootId ?? questionId,
        messageId: reply.id,
        questionId,
        body,
      })
    return { id: reply.id, rootId: reply.rootId, state, channel } as const
  })
  if (!ended) return null

  await nudgeFromRun(ctx, ended.channel)
  return { id: ended.id, state: ended.state }
}
