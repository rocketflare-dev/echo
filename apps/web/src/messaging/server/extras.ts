/**
 * A message as the API answers it: its thread, reactions, files and mentioned names added. Always
 * four queries, run together, however many messages there are.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import type { Message } from '@rocketflare/shared/messages/index'
import { REACTION_NAMES_MAX, type Reaction } from '@rocketflare/shared/reactions/index'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { messagingReactions, messagingThreadMembers } from '../db/schema'
import { belongsToWorkspace } from './access'
import { filesOf } from './files/service'
import { mentionsIn } from './mentions/parse'
import type { Db, Found } from './store'

async function reactionsOf(db: Db, ctx: RequestCtx, messageIds: string[]) {
  const r = messagingReactions
  const first = sql`min(${r.createdAt})`
  const rows = await db
    .select({
      messageId: r.messageId,
      emoji: r.emoji,
      count: sql<number>`count(*)::int`,
      mine: sql<boolean>`bool_or(${r.userId} = ${ctx.userId})`,
      // Cut in the database: a popular reaction sends ten names, not everyone's.
      names: sql<string[] | null>`(array_agg(${users.name} order by ${r.createdAt}, ${r.userId})
        filter (where ${users.name} is not null))[1:${sql.raw(String(REACTION_NAMES_MAX))}]`,
    })
    .from(r)
    .innerJoin(users, eq(users.id, r.userId))
    .where(and(eq(r.tenantId, ctx.tenantId), inArray(r.messageId, messageIds)))
    .groupBy(r.messageId, r.emoji)
    .orderBy(first, r.emoji)
  const byMessage = new Map<string, Reaction[]>()
  for (const { messageId, names, ...reaction } of rows) {
    const list = byMessage.get(messageId) ?? []
    list.push({ ...reaction, names: names ?? [] })
    byMessage.set(messageId, list)
  }
  return byMessage
}

/** Names of this workspace's members only: an id from elsewhere stays an id. */
async function namesOf(db: Db, ctx: RequestCtx, userIds: string[]) {
  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(tenantUsers)
    .innerJoin(users, eq(users.id, tenantUsers.userId))
    .where(
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        inArray(tenantUsers.userId, userIds),
        belongsToWorkspace
      )
    )
  return new Map(rows.map(row => [row.id, row]))
}

/** How far the caller has read in each of these threads they are in. */
async function threadReads(db: Db, ctx: RequestCtx, rootIds: string[]) {
  const t = messagingThreadMembers
  const rows = await db
    .select({ rootId: t.rootId, lastReadSeq: t.lastReadSeq })
    .from(t)
    .where(and(eq(t.tenantId, ctx.tenantId), eq(t.userId, ctx.userId), inArray(t.rootId, rootIds)))
  return new Map(rows.map(row => [row.rootId, row.lastReadSeq]))
}

export async function toMessages(db: Db, ctx: RequestCtx, found: Found[]): Promise<Message[]> {
  if (!found.length) return []
  const mentioned = found.map(({ message }) => mentionsIn(message.body).people)
  const [reactions, names, reads, files] = await Promise.all([
    reactionsOf(
      db,
      ctx,
      found.map(f => f.message.id)
    ),
    namesOf(db, ctx, [...new Set(mentioned.flat())]),
    threadReads(
      db,
      ctx,
      found.filter(f => f.message.lastReplySeq > 0).map(f => f.message.id)
    ),
    filesOf(
      db,
      ctx,
      found.map(f => f.message.id)
    ),
  ])
  return found.map(({ message, author }, i) => {
    const read = reads.get(message.id)
    return {
      id: message.id,
      channelId: message.channelId,
      clientId: message.clientId,
      rootId: message.rootId,
      seq: message.seq,
      rev: message.rev,
      author,
      body: message.body,
      createdAt: message.createdAt,
      editedAt: message.editedAt,
      deletedAt: message.deletedAt,
      thread:
        message.lastReplySeq > 0 && message.lastReplyAt
          ? {
              replyCount: message.replyCount,
              lastSeq: message.lastReplySeq,
              lastReplyAt: message.lastReplyAt,
              unread: read !== undefined && read < message.lastReplySeq,
            }
          : null,
      reactions: reactions.get(message.id) ?? [],
      files: files.get(message.id) ?? [],
      mentions: (mentioned[i] ?? []).flatMap(id => names.get(id) ?? []),
    }
  })
}

export async function toMessage(db: Db, ctx: RequestCtx, found: Found): Promise<Message> {
  const [message] = await toMessages(db, ctx, [found])
  if (!message) throw new Error('toMessage: nothing to answer')
  return message
}
