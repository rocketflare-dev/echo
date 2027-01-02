/**
 * Home, the caller's own page (`@rocketflare/shared/home/index`). Every query names the caller, joins their
 * membership of the conversation and asks `mayBeShown` before the limit, so what they may no longer see
 * neither shows nor takes a place on the page. No model is asked anything here.
 */
import { nudgeUsers, realtimeEvent } from '@rocketflare/kit-sdk/events'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import {
  HOME_DAYS,
  HOME_ITEMS_MAX,
  type Home,
  type HomeItem,
  type HomeKind,
  MESSAGING_HOME_ENTITY,
  type SettleItem,
} from '@rocketflare/shared/home/index'
import {
  type AnyColumn,
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import {
  messagingChannelMembers,
  messagingChannels,
  messagingHomeItems,
  messagingMentions,
  messagingMessages,
} from '../../db/schema'
import { requireMemberOfRequest, requireWorkspaceMember } from '../access'
import { mentionNotBlocked } from '../blocking/rules'
import { notEchoConversation } from '../echo/conversation'
import { refuseGuest } from '../guests/rules'
import { ownNoticing, workspaceNoticing } from '../noticing/settings'
import { mayBeShown, shownMessages } from '../noticing/shown'
import { waitingForSomeone } from './waiting'

const h = messagingHomeItems
const m = messagingMessages
const c = messagingChannels
const cm = messagingChannelMembers
const n = messagingMentions

/** The kinds of `needsYou`: done with a message in one of them is done with it in all. */
const NEEDS_YOU: HomeKind[] = ['asked', 'mention', 'direct']
/** The kinds only reading makes: each has its row before the person can be done with it. */
const READ_KINDS: HomeKind[] = ['promise', 'waiting', 'asked']

const GUESTS_HAVE_NO_HOME = 'Guests have no Home page'

interface Found {
  kind: HomeKind
  channelId: string
  messageId: string
  rootId: string | null
  seq: number
  sentAt: Date
}

const found = {
  channelId: m.channelId,
  messageId: m.id,
  rootId: m.rootId,
  seq: m.seq,
  sentAt: m.createdAt,
}

const ofChannel = and(eq(c.tenantId, m.tenantId), eq(c.id, m.channelId))

/** The caller is in the conversation now: leaving one, public too, takes its lines away. */
const stillIn = (ctx: RequestCtx) =>
  and(eq(cm.tenantId, m.tenantId), eq(cm.channelId, m.channelId), eq(cm.userId, ctx.userId))

/** The caller has not said they are done with this message. */
const notDone = (ctx: RequestCtx, messageId: AnyColumn | SQL) =>
  notExists(
    ctx.db
      .select({ one: sql`1` })
      .from(h)
      .where(
        and(
          eq(h.tenantId, ctx.tenantId),
          eq(h.userId, ctx.userId),
          eq(h.messageId, messageId),
          inArray(h.kind, NEEDS_YOU),
          isNotNull(h.doneAt)
        )
      )
  )

/** What reading found, and is neither done nor settled. */
async function read(
  ctx: RequestCtx,
  kind: 'promise' | 'waiting' | 'asked',
  since: Date
): Promise<Found[]> {
  const rows = await ctx.db
    .select(found)
    .from(h)
    .innerJoin(
      m,
      and(eq(m.tenantId, h.tenantId), eq(m.channelId, h.channelId), eq(m.id, h.messageId))
    )
    .innerJoin(c, ofChannel)
    .innerJoin(cm, stillIn(ctx))
    .where(
      and(
        eq(h.tenantId, ctx.tenantId),
        eq(h.userId, ctx.userId),
        eq(h.kind, kind),
        isNull(h.doneAt),
        isNull(h.settledAt),
        gte(m.createdAt, since),
        kind === 'asked' ? notDone(ctx, h.messageId) : undefined,
        mayBeShown(ctx)
      )
    )
    .orderBy(kind === 'asked' ? desc(m.createdAt) : asc(m.createdAt), asc(m.id))
    .limit(HOME_ITEMS_MAX)
  return rows.map(one => ({ kind, ...one }))
}

/** Mentions by name that the caller has written nothing after, in the same place. */
async function mentioned(ctx: RequestCtx, since: Date): Promise<Found[]> {
  const mine = alias(messagingMessages, 'mine')
  const byMe = and(
    eq(mine.tenantId, ctx.tenantId),
    eq(mine.channelId, n.channelId),
    eq(mine.authorUserId, ctx.userId),
    isNull(mine.deletedAt)
  )
  const rows = await ctx.db
    .select(found)
    .from(n)
    .innerJoin(
      m,
      and(eq(m.tenantId, n.tenantId), eq(m.channelId, n.channelId), eq(m.id, n.messageId))
    )
    .innerJoin(c, ofChannel)
    .innerJoin(cm, stillIn(ctx))
    .where(
      and(
        eq(n.tenantId, ctx.tenantId),
        eq(n.userId, ctx.userId),
        eq(n.viaChannel, false),
        // Never before its message, so this narrows by the index and loses nothing.
        gte(n.createdAt, since),
        gte(m.createdAt, since),
        // In the thread: later in it. Outside one: any reply of theirs in its thread.
        notExists(
          ctx.db
            .select({ one: sql`1` })
            .from(mine)
            .where(
              and(
                byMe,
                eq(mine.rootId, sql`coalesce(${n.rootId}, ${n.messageId})`),
                or(isNull(n.rootId), gt(mine.seq, n.seq))
              )
            )
        ),
        // Outside a thread: also a later message of theirs in the channel.
        notExists(
          ctx.db
            .select({ one: sql`1` })
            .from(mine)
            .where(and(byMe, isNull(n.rootId), isNull(mine.rootId), gt(mine.seq, n.seq)))
        ),
        notDone(ctx, n.messageId),
        mentionNotBlocked(ctx.db, ctx.tenantId, ctx.userId),
        mayBeShown(ctx)
      )
    )
    .orderBy(desc(m.createdAt), desc(m.id))
    .limit(HOME_ITEMS_MAX)
  return rows.map(one => ({ kind: 'mention', ...one }))
}

/** Of each direct message with something unread, the newest message somebody else wrote. */
async function unread(ctx: RequestCtx, since: Date): Promise<Found[]> {
  const newest = ctx.db
    .select(found)
    .from(m)
    .where(
      and(
        eq(m.tenantId, cm.tenantId),
        eq(m.channelId, cm.channelId),
        isNull(m.rootId),
        gt(m.seq, cm.lastReadSeq),
        or(isNull(m.authorUserId), ne(m.authorUserId, ctx.userId)),
        mayBeShown(ctx)
      )
    )
    .orderBy(desc(m.seq))
    .limit(1)
    .as('newest')
  const rows = await ctx.db
    .select({
      channelId: newest.channelId,
      messageId: newest.messageId,
      rootId: newest.rootId,
      seq: newest.seq,
      sentAt: newest.sentAt,
    })
    .from(cm)
    .innerJoin(c, and(eq(c.tenantId, cm.tenantId), eq(c.id, cm.channelId)))
    .innerJoinLateral(newest, sql`true`)
    .where(
      and(
        eq(cm.tenantId, ctx.tenantId),
        eq(cm.userId, ctx.userId),
        eq(c.kind, 'dm'),
        notEchoConversation(),
        // Not in the lateral: done with the newest does not bring up the one before it.
        gte(newest.sentAt, since),
        notDone(ctx, sql`${newest.messageId}`)
      )
    )
    .orderBy(desc(newest.sentAt))
    .limit(HOME_ITEMS_MAX)
  return rows.map(one => ({ kind: 'direct', ...one }))
}

export async function home(ctx: RequestCtx): Promise<Home> {
  requireMemberOfRequest(ctx)
  refuseGuest(ctx, GUESTS_HAVE_NO_HOME)
  const since = new Date(Date.now() - HOME_DAYS * 24 * 60 * 60 * 1000)
  const [own, workspace, promise, waiting, asked, mention, direct, cards] = await Promise.all([
    ownNoticing(ctx.db, ctx.tenantId, ctx.userId),
    workspaceNoticing(ctx.db, ctx.tenantId),
    read(ctx, 'promise', since),
    read(ctx, 'waiting', since),
    read(ctx, 'asked', since),
    mentioned(ctx, since),
    unread(ctx, since),
    waitingForSomeone(ctx),
  ])
  const reading = own.home && workspace.home
  const askedHere = reading ? asked : []
  // One line for each message, `asked` before `mention` before `direct`.
  const once = new Map<string, Found>()
  const askedIn = new Set(askedHere.map(one => one.channelId))
  for (const one of [...askedHere, ...mention, ...direct.filter(d => !askedIn.has(d.channelId))])
    if (!once.has(one.messageId)) once.set(one.messageId, one)
  const needsYou = [...once.values()]
    .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
    .slice(0, HOME_ITEMS_MAX)
  const promised = reading ? promise : []
  const open = reading ? waiting : []

  const shown = await shownMessages(
    ctx,
    [...needsYou, ...promised, ...open].map(one => one.messageId)
  )
  const items = (list: Found[]): HomeItem[] =>
    list.flatMap(one => {
      const message = shown.get(one.messageId)
      return message ? [{ ...one, author: message.author, text: message.text }] : []
    })
  return {
    reading,
    readingAllowed: workspace.home,
    needsYou: items(needsYou),
    promised: items(promised),
    waiting: items(open),
    waitingForSomeone: cards,
  }
}

export async function settle(ctx: RequestCtx, input: SettleItem): Promise<void> {
  await requireWorkspaceMember(ctx)
  refuseGuest(ctx, GUESTS_HAVE_NO_HOME)
  const { kind, done } = input
  const messageId = input.messageId.toLowerCase()
  const message = (await shownMessages(ctx, [messageId])).get(messageId)
  if (!message) ctx.notFound('Message not found')
  const own = and(
    eq(h.tenantId, ctx.tenantId),
    eq(h.userId, ctx.userId),
    eq(h.messageId, messageId),
    eq(h.kind, kind)
  )
  const doneAt = done ? new Date() : null
  if (READ_KINDS.includes(kind)) {
    const changed = await ctx.db
      .update(h)
      .set({ doneAt, updatedAt: new Date() })
      .where(own)
      .returning({ messageId: h.messageId })
    if (!changed.length) ctx.notFound('Item not found')
  } else if (done) {
    await ctx.db
      .insert(h)
      .values({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        kind,
        channelId: message.channelId,
        messageId,
        doneAt,
      })
      .onConflictDoUpdate({
        target: [h.tenantId, h.userId, h.messageId, h.kind],
        set: { doneAt, updatedAt: new Date() },
      })
  } else await ctx.db.delete(h).where(own)
  // The caller's own tabs, and nobody else.
  nudgeUsers(
    ctx.realtime,
    [ctx.userId],
    realtimeEvent('entity.changed', ctx.tenantId, { entity: MESSAGING_HOME_ENTITY })
  )
}
