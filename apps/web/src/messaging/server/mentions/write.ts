/**
 * The mention rows of one message, written in its own transaction under the channel's lock. A row for
 * someone outside the channel is kept and hidden by every read; `reached`, `lost` and the thread
 * people returned here are only ever people in the channel, so a nudge to them tells nobody else.
 */
import { rows } from '@rocketflare/kit-sdk/db'
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import type { SentMessage } from '@rocketflare/shared/messages/index'
import { and, eq, inArray, isNull, not, type SQL, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingChannelMembers,
  messagingMentions,
} from '../../db/schema'
import { belongsToWorkspace } from '../access'
import { knownTo } from '../guests/rules'
import type { Db } from '../store'
import { mentionsIn } from './parse'
import { requireChannelMention } from './permission'

export interface MentionTarget {
  channel: Pick<MessagingChannelRow, 'id' | 'kind' | 'createdByUserId' | 'isCommunity'>
  messageId: string
  rootId: string | null
  seq: number
}

/** An app's message: it has no sender, and asks no permission of the channel. */
export type AppTarget = Omit<MentionTarget, 'channel'> & { channel: { id: string } }

const list = (ids: string[]) =>
  sql.join(
    ids.map(id => sql`${id}`),
    sql`, `
  )

/** Which of these are in the channel. */
export async function inChannelAmong(
  db: Db,
  ctx: Pick<PersonCtx, 'tenantId'>,
  channelId: string,
  userIds: string[]
): Promise<string[]> {
  if (!userIds.length) return []
  const m = messagingChannelMembers
  const found = await db
    .select({ userId: m.userId })
    .from(m)
    .where(
      and(eq(m.tenantId, ctx.tenantId), eq(m.channelId, channelId), inArray(m.userId, userIds))
    )
  return found.map(row => row.userId)
}

/** One `insert … select`; the ids newly given a row. */
async function insertRows(
  tx: Db,
  target: AppTarget,
  viaChannel: boolean,
  from: SQL
): Promise<string[]> {
  const added = rows<{ user_id: string }>(
    await tx.execute(sql`
      insert into messaging_mentions
        (tenant_id, channel_id, message_id, user_id, root_id, seq, via_channel)
      select p.tenant_id, ${target.channel.id}::uuid, ${target.messageId}::uuid, p.user_id,
        ${target.rootId}::uuid, ${target.seq}::bigint, ${viaChannel}::boolean
      ${from}
      on conflict do nothing
      returning user_id`)
  )
  return added.map(row => row.user_id)
}

/** By name: members of this workspace only, so any other id reaches nobody. */
const insertNamed = (tx: Db, ctx: PersonCtx, target: MentionTarget, userIds: string[]) =>
  userIds.length
    ? insertRows(
        tx,
        target,
        false,
        sql`from ${tenantUsers} p where p.tenant_id = ${ctx.tenantId}
          and p.role <> 'support' and p.user_id in (${list(userIds)})
          and ${knownTo({ ...ctx, db: tx }, sql`p.user_id`)}`
      )
    : Promise.resolve([])

/** Everyone in the channel, but `sender`. */
const insertChannel = (tx: Db, tenantId: string, target: AppTarget, sender?: string) =>
  insertRows(
    tx,
    target,
    true,
    sql`from ${messagingChannelMembers} p where p.tenant_id = ${tenantId}
      and p.channel_id = ${target.channel.id}
      and p.user_id is distinct from ${sender ?? null}::uuid`
  )

/** By name, of people already known to be in the channel. */
const insertKnown = (
  tx: Db,
  tenantId: string,
  target: AppTarget,
  userIds: string[],
  read = false
) =>
  userIds.length
    ? tx
        .insert(messagingMentions)
        .values(
          userIds.map(userId => ({
            tenantId,
            channelId: target.channel.id,
            messageId: target.messageId,
            userId,
            rootId: target.rootId,
            seq: target.seq,
            viaChannel: false,
            readAt: read ? new Date() : null,
          }))
        )
        .onConflictDoNothing()
    : Promise.resolve()

/** A new message of an app's. `everyone`: it is urgent, and counts as a mention of the whole channel. */
export async function addAppMentions(
  tx: Db,
  tenantId: string,
  target: AppTarget,
  { people, everyone }: { people: string[]; everyone: boolean }
) {
  await insertKnown(tx, tenantId, target, people)
  const byChannel = everyone ? await insertChannel(tx, tenantId, target) : []
  return { reached: [...people, ...byChannel], named: people }
}

/**
 * A changed one. Quiet: whoever is newly named has it as read. Whoever was reached as urgent stays.
 * Answers who it no longer reaches.
 */
export async function editAppMentions(
  tx: Db,
  tenantId: string,
  target: AppTarget,
  people: string[]
): Promise<string[]> {
  const n = messagingMentions
  const gone = await tx
    .delete(n)
    .where(
      and(
        eq(n.tenantId, tenantId),
        eq(n.messageId, target.messageId),
        eq(n.viaChannel, false),
        people.length ? not(inArray(n.userId, people)) : undefined
      )
    )
    .returning({ userId: n.userId })
  await insertKnown(tx, tenantId, target, people, true)
  return inChannelAmong(
    tx,
    { tenantId },
    target.channel.id,
    gone.map(row => row.userId)
  )
}

const others = (ctx: PersonCtx, userIds: string[]) => userIds.filter(id => id !== ctx.userId)

/** A new message. Refused `@channel` throws, and the transaction saves nothing. */
export async function addMentions(tx: Db, ctx: PersonCtx, target: MentionTarget, body: string) {
  const wanted = mentionsIn(body)
  if (wanted.channel) await requireChannelMention(tx, ctx, target.channel)
  const people = others(ctx, wanted.people)
  const named = await insertNamed(tx, ctx, target, people)
  const byChannel = wanted.channel ? await insertChannel(tx, ctx.tenantId, target, ctx.userId) : []
  const namedIn = await inChannelAmong(tx, ctx, target.channel.id, named)
  return { reached: [...namedIn, ...byChannel], named: namedIn }
}

/** Make the rows match the new text. A kept row keeps its read state. */
export async function editMentions(
  tx: Db,
  ctx: RequestCtx,
  target: MentionTarget,
  oldBody: string,
  body: string
) {
  const before = mentionsIn(oldBody)
  const after = mentionsIn(body)
  // Keeping `@channel` needs no new permission and adds nobody.
  const addsChannel = after.channel && !before.channel
  if (addsChannel) await requireChannelMention(tx, ctx, target.channel)

  const people = others(ctx, after.people)
  const named = new Set(people)
  const m = messagingMentions
  const ofMessage = and(eq(m.tenantId, ctx.tenantId), eq(m.messageId, target.messageId))
  const had = await tx
    .select({ userId: m.userId, viaChannel: m.viaChannel })
    .from(m)
    .where(ofMessage)
  const inside = new Set(
    await inChannelAmong(tx, ctx, target.channel.id, [
      ...new Set([...had.map(row => row.userId), ...people]),
    ])
  )
  const stays = (userId: string) => named.has(userId) || (after.channel && inside.has(userId))
  const gone = had.filter(row => !stays(row.userId)).map(row => row.userId)
  if (gone.length) await tx.delete(m).where(and(ofMessage, inArray(m.userId, gone)))
  for (const viaChannel of [true, false]) {
    // By name before and now by `@channel` alone, or the other way round.
    const flip = had
      .filter(row => row.viaChannel !== viaChannel && stays(row.userId))
      .filter(row => named.has(row.userId) !== viaChannel)
      .map(row => row.userId)
    if (flip.length)
      await tx
        .update(m)
        .set({ viaChannel })
        .where(and(ofMessage, inArray(m.userId, flip)))
  }
  const added = await insertNamed(tx, ctx, target, people)
  const byChannel = addsChannel ? await insertChannel(tx, ctx.tenantId, target, ctx.userId) : []
  const addedIn = await inChannelAmong(tx, ctx, target.channel.id, added)
  return {
    reached: [...addedIn, ...byChannel],
    lost: gone.filter(id => inside.has(id)),
    named: people.filter(id => inside.has(id)),
  }
}

/** A deleted message's rows go; answers who in the channel it no longer reaches. */
export async function removeMentions(
  tx: Db,
  ctx: Pick<RequestCtx, 'tenantId'>,
  channelId: string,
  messageId: string
) {
  const m = messagingMentions
  const gone = await tx
    .delete(m)
    .where(and(eq(m.tenantId, ctx.tenantId), eq(m.messageId, messageId)))
    .returning({ userId: m.userId })
  return inChannelAmong(
    tx,
    ctx,
    channelId,
    gone.map(row => row.userId)
  )
}

/**
 * Mark the caller's mentions in the channel's own messages (`rootId` null) or in one thread's
 * replies, up to `seq`, as read. True when any was unread.
 */
export async function readMentions(
  ctx: RequestCtx,
  channelId: string,
  rootId: string | null,
  seq: number
): Promise<boolean> {
  const m = messagingMentions
  const read = await ctx.db
    .update(m)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(m.tenantId, ctx.tenantId),
        eq(m.userId, ctx.userId),
        eq(m.channelId, channelId),
        isNull(m.readAt),
        rootId ? eq(m.rootId, rootId) : isNull(m.rootId),
        sql`${m.seq} <= ${seq}`
      )
    )
    .returning({ userId: m.userId })
  return read.length > 0
}

/** For the author alone: the workspace's people the text names who are not in the channel. */
export async function notInChannel(
  db: Db,
  ctx: PersonCtx,
  channelId: string,
  body: string
): Promise<SentMessage['notInChannel']> {
  const people = others(ctx, mentionsIn(body).people)
  if (!people.length) return []
  return db
    .select({ id: users.id, name: users.name })
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .leftJoin(
      messagingChannelMembers,
      and(
        eq(messagingChannelMembers.tenantId, tenantUsers.tenantId),
        eq(messagingChannelMembers.channelId, channelId),
        eq(messagingChannelMembers.userId, tenantUsers.userId)
      )
    )
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        inArray(tenantUsers.userId, people),
        belongsToWorkspace,
        knownTo({ ...ctx, db }, tenantUsers.userId),
        isNull(messagingChannelMembers.userId)
      )
    )
    .orderBy(users.name, users.id)
}
