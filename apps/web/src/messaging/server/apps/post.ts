/**
 * What an app posts, changes and takes back, with no person signed in. It never asks Echo, is not read for facts
 * or for what Echo notices, and a change is quiet. Under the channel's lock, so two posts with one key make one
 * message.
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import { BadRequestError, ConflictError, ForbiddenError } from '@rocketflare/kit-sdk/errors'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  APP_CHANNEL_NEEDED,
  APP_CHANNEL_REFUSED,
  APP_THREAD_MISSING,
  APP_URGENT_AN_HOUR,
  type AppMe,
  type Posted,
} from '@rocketflare/shared/apps/index'
import { CARD_FIELDS_MAX, type MessageCard } from '@rocketflare/shared/cards/index'
import { cardBody } from '@rocketflare/shared/cards/text'
import { openMessagePath } from '@rocketflare/shared/notifications/index'
import { and, asc, count, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import {
  messagingAppChannels,
  messagingApps,
  messagingChannelMembers,
  messagingChannels,
  messagingMentions,
  messagingMessages,
} from '../../db/schema'
import { belongsToWorkspace } from '../access'
import { touchQuestionsAbout } from '../echo/about'
import { newAppMessage } from '../extras'
import { nudgeWaitingIn } from '../home/waits'
import { mentionsIn } from '../mentions/parse'
import { addAppMentions, editAppMentions } from '../mentions/write'
import {
  afterErase,
  type Eraser,
  eraseReportedMessage,
  queuePush,
  takeReply,
} from '../messages/service'
import {
  editOf,
  nudgeArrived,
  nudgeChanged,
  nudgeMentioned,
  nudgeMessages,
  sendsMessages,
} from '../nudges'
import { markThreadDue, queueThread } from '../search/mark'
import { type Db, inChannel, selectMessages, takeNext } from '../store'
import { addThreadMembers } from '../threads/members'
import type { FoundApp } from './keys'
import { addressesIn, type Written, written } from './words'

const m = messagingMessages
const a = messagingApps
const link = messagingAppChannels

/** What posting needs of the request: everything but a person. */
export type AppCtx = Eraser

/** Where it may post. */
async function channelsOf(db: Db, app: FoundApp) {
  return db
    .select({
      id: messagingChannels.id,
      name: messagingChannels.name,
    })
    .from(link)
    .innerJoin(
      messagingChannels,
      and(eq(messagingChannels.tenantId, link.tenantId), eq(messagingChannels.id, link.channelId))
    )
    .where(and(eq(link.tenantId, app.tenantId), eq(link.appId, app.id)))
    .orderBy(asc(link.createdAt), asc(link.channelId))
}

export async function appMe(ctx: AppCtx, app: FoundApp): Promise<AppMe> {
  const channels = await channelsOf(ctx.db, app)
  return {
    workspace: { name: app.workspaceName },
    app: { id: app.id, name: app.name, mayNotify: app.mayNotify },
    channels: channels.map(one => ({ id: one.id, name: one.name ?? '' })),
  }
}

const refused = () => new ForbiddenError('This app may not post there', APP_CHANNEL_REFUSED)

/** The channel it named, by id or name; its only one when it named none. */
async function channelFor(ctx: AppCtx, app: FoundApp, asked: string | undefined): Promise<string> {
  const channels = await channelsOf(ctx.db, app)
  const named = asked?.replace(/^#/, '')
  if (asked === undefined && channels.length > 1)
    throw new BadRequestError('Say which channel', APP_CHANNEL_NEEDED)
  const found =
    asked === undefined
      ? channels[0]
      : (channels.find(one => one.id === asked) ?? channels.find(one => one.name === named))
  if (!found) throw refused()
  return found.id
}

/** The channel's lock, then that the app is still there and still in it. */
async function lockFor(tx: Db, app: FoundApp, channelId: string) {
  const [channel] = await tx
    .select({
      id: messagingChannels.id,
      kind: messagingChannels.kind,
      isCommunity: messagingChannels.isCommunity,
    })
    .from(messagingChannels)
    .where(and(eq(messagingChannels.tenantId, app.tenantId), eq(messagingChannels.id, channelId)))
    .for('no key update')
  const [still] = await tx
    .select({ id: a.id })
    .from(link)
    .innerJoin(a, and(eq(a.tenantId, link.tenantId), eq(a.id, link.appId), isNull(a.revokedAt)))
    .where(
      and(eq(link.tenantId, app.tenantId), eq(link.appId, app.id), eq(link.channelId, channelId))
    )
  if (!channel || !still) throw refused()
  return channel
}

/** This app's message of that name in that channel. */
async function ownMessage(tx: Db, app: FoundApp, channelId: string, key: string) {
  const [found] = await tx
    .select()
    .from(m)
    .where(and(inChannel(app.tenantId, channelId), eq(m.appId, app.id), eq(m.appKey, key)))
  return found
}

/** The people in the channel who have one of these addresses. */
async function peopleAt(tx: Db, app: FoundApp, channelId: string, addresses: string[]) {
  if (!addresses.length) return new Map<string, string>()
  const cm = messagingChannelMembers
  const found = await tx
    .select({ id: users.id, email: users.email })
    .from(cm)
    .innerJoin(
      tenantUsers,
      and(
        eq(tenantUsers.tenantId, cm.tenantId),
        eq(tenantUsers.userId, cm.userId),
        belongsToWorkspace
      )
    )
    .innerJoin(users, eq(users.id, cm.userId))
    .where(
      and(
        eq(cm.tenantId, app.tenantId),
        eq(cm.channelId, channelId),
        inArray(sql`lower(${users.email})`, addresses)
      )
    )
  return new Map(found.map(one => [one.email.toLowerCase(), one.id]))
}

/** Whether another urgent one is let through this hour. Holds the app's row, so two channels count in turn. */
async function mayBeUrgent(tx: Db, app: FoundApp): Promise<boolean> {
  const [row] = await tx
    .select({ mayNotify: a.mayNotify })
    .from(a)
    .where(and(eq(a.tenantId, app.tenantId), eq(a.id, app.id)))
    .for('no key update')
  if (!row?.mayNotify) return false
  const [sent] = await tx
    .select({ total: count() })
    .from(m)
    .where(
      and(
        eq(m.tenantId, app.tenantId),
        eq(m.appId, app.id),
        m.appUrgent,
        gt(m.createdAt, sql`now() - interval '1 hour'`)
      )
    )
  return (sent?.total ?? 0) < APP_URGENT_AN_HOUR
}

/** The same whatever order the database gives a stored object's keys in. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, one) =>
    one && typeof one === 'object' && !Array.isArray(one)
      ? Object.fromEntries(Object.entries(one).sort(([x], [y]) => (x < y ? -1 : 1)))
      : one
  )

/** The first reply brings the original's named people into the thread. */
async function addNamedAbove(tx: Db, app: FoundApp, channelId: string, rootId: string) {
  const n = messagingMentions
  const named = await tx
    .select({ userId: n.userId })
    .from(n)
    .where(and(eq(n.tenantId, app.tenantId), eq(n.messageId, rootId), eq(n.viaChannel, false)))
  await addThreadMembers(
    tx,
    app,
    channelId,
    rootId,
    named.map(one => one.userId),
    0
  )
}

const messageUrl = (
  ctx: AppCtx,
  channelId: string,
  { rootId, seq }: { rootId: string | null; seq: number }
) => {
  const thread = rootId ? `thread=${rootId}&` : ''
  const path = openMessagePath(ctx.tenantId, `/channels/${channelId}?${thread}message=${seq}`)
  return new URL(path, ctx.config.APP_URL).href
}

/** What a service's webhook asks beside the post (`./services`). */
export interface FromService {
  /** Nothing is posted where there is no message of this `key`. */
  onlyChange?: boolean
  /** A change tells only what changed: the rest of the card there stays. */
  keeps?: boolean
  /** When the service last changed the thing. Kept in the card: one that is older changes nothing. */
  asOf?: string
  /** A status that nothing takes back. */
  final?: string
  /** A status that ends a message: it stays as it is, and what comes later under its `key` is a new one. */
  ends?: string
}

type Kept = MessageCard & { asOf?: string }

/** `next` over what the message's card said, its fields by name. */
function keptOver({ asOf: _, ...was }: Kept, next: MessageCard): MessageCard {
  const said = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined))
  const renamed = new Set(next.fields.map(one => one.name))
  const fields = [...was.fields.filter(one => !renamed.has(one.name)), ...next.fields]
  return { ...was, ...(said as MessageCard), fields: fields.slice(0, CARD_FIELDS_MAX) }
}

/** A delivery that came late: older than what the card shows, or behind its last status. */
const isLate = (kept: Kept | null, next: MessageCard | null, { asOf, final }: FromService) =>
  !!kept &&
  !!asOf &&
  ((!!kept.asOf && asOf < kept.asOf) ||
    (!!final && kept.status?.label === final && next?.status?.label !== final))

async function asPosted(ctx: AppCtx, channelId: string, id: string) {
  const [found] = await selectMessages(
    ctx.db,
    ctx.tenantId,
    and(inChannel(ctx.tenantId, channelId), eq(m.id, id))
  )
  return found && newAppMessage(ctx.db, ctx.tenantId, found)
}

/** `created: false`: it had one of this `key` there. Null: `onlyChange`, and there was none. */
async function send(
  ctx: AppCtx,
  app: FoundApp,
  post: Written,
  from: FromService = {}
): Promise<Posted | null> {
  const channelId = await channelFor(ctx, app, post.channel)
  const { key, threadKey, urgent } = post

  const sent = await transaction(ctx.db, async tx => {
    const channel = await lockFor(tx, app, channelId)
    const people = await peopleAt(tx, app, channelId, addressesIn(post))
    let { body, card } = written(post, people)
    let before = key ? await ownMessage(tx, app, channelId, key) : undefined
    const last = (before?.card ?? null) as Kept | null
    if (from.keeps && last && card) {
      card = keptOver(last, card)
      body = cardBody(card)
    }
    // Only those resolved: nothing else in an app's words is a mention.
    const here = new Set(people.values())
    const named = mentionsIn(body).people.filter(id => here.has(id))
    if (before && from.ends && last?.status?.label === from.ends && !isLate(last, card, from)) {
      const again = card?.status?.label === from.ends
      const later: Kept = { ...last, asOf: from.asOf }
      await tx
        .update(m)
        .set(again ? { card: later } : { appKey: null })
        .where(and(inChannel(ctx.tenantId, channelId), eq(m.id, before.id)))
      if (again) {
        const { id, rootId, seq } = before
        return {
          id,
          rootId,
          seq,
          channel,
          created: false as const,
          changed: false as const,
          lost: [],
        }
      }
      before = undefined
    }
    if (!before && from.onlyChange) return null
    const stored: Kept | null = card && from.asOf ? { ...card, asOf: from.asOf } : card
    if (before) {
      const place = { id: before.id, rootId: before.rootId, seq: before.seq }
      const kept = before.card as Kept | null
      const { asOf: _, ...was } = kept ?? {}
      const differs =
        !isLate(kept, card, from) &&
        (before.body !== body || canonical(kept && was) !== canonical(card))
      // The same card of a later time: only the time is kept, so that what came between stays late.
      if (!differs && from.asOf && kept?.asOf && from.asOf > kept.asOf && !isLate(kept, card, from))
        await tx
          .update(m)
          .set({ card: stored })
          .where(and(inChannel(ctx.tenantId, channelId), eq(m.id, before.id)))
      const change = differs ? await takeNext(tx, ctx, channelId) : null
      if (!change)
        return { ...place, channel, created: false as const, changed: false as const, lost: [] }
      const { rev } = change
      await tx
        .update(m)
        .set({ body, card: stored, rev, editedAt: new Date() })
        .where(and(inChannel(ctx.tenantId, channelId), eq(m.id, before.id)))
      const touched = await touchQuestionsAbout(tx, ctx, channelId, before.id, rev)
      await markThreadDue(tx, ctx, channelId, before.rootId ?? before.id, rev)
      const lost = await editAppMentions(
        tx,
        ctx.tenantId,
        { channel, messageId: before.id, rootId: before.rootId, seq: before.seq },
        named
      )
      return {
        ...place,
        channel,
        created: false as const,
        changed: true as const,
        lost,
        rev,
        touched,
        // Settled, marked now, or still waiting with other words.
        waits: (kept?.waiting || card?.waiting) === true,
      }
    }

    let rootId: string | null = null
    if (threadKey) {
      const above = await ownMessage(tx, app, channelId, threadKey)
      if (!above)
        throw new ConflictError('There is no message of that threadKey', APP_THREAD_MISSING)
      rootId = above.rootId ?? above.id
    }
    const counted = urgent && (await mayBeUrgent(tx, app))
    let rev: number
    let seq: number
    if (rootId) {
      rev = (await takeNext(tx, ctx, channelId)).rev
      const root = await takeReply(tx, ctx, channelId, rootId, { rev, due: true })
      if (!root)
        throw new ConflictError('There is no message of that threadKey', APP_THREAD_MISSING)
      seq = root.lastReplySeq
    } else {
      const [place] = await tx
        .update(messagingChannels)
        .set({
          lastSeq: sql`${messagingChannels.lastSeq} + 1`,
          lastRev: sql`${messagingChannels.lastRev} + 1`,
        })
        .where(
          and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channelId))
        )
        .returning({ seq: messagingChannels.lastSeq, rev: messagingChannels.lastRev })
      if (!place) throw refused()
      ;({ seq, rev } = place)
    }
    const id = crypto.randomUUID()
    await tx.insert(m).values({
      id,
      tenantId: ctx.tenantId,
      channelId,
      clientId: crypto.randomUUID(),
      appId: app.id,
      appKey: key ?? null,
      appUrgent: counted,
      rootId,
      seq,
      rev,
      body,
      card: stored,
      indexDueRev: rootId ? undefined : rev,
    })
    const mentions = await addAppMentions(
      tx,
      ctx.tenantId,
      { channel, messageId: id, rootId, seq },
      { people: named, everyone: counted }
    )
    if (rootId) {
      if (seq === 1) await addNamedAbove(tx, app, channelId, rootId)
      await addThreadMembers(tx, ctx, channelId, rootId, mentions.named, seq - 1)
    }
    return {
      id,
      rootId,
      seq,
      rev,
      channel,
      created: true as const,
      reached: mentions.reached,
      notified: counted,
      waits: card?.waiting === true,
    }
  })

  if (!sent) return null
  const answer: Posted = {
    id: sent.id,
    url: messageUrl(ctx, channelId, sent),
    created: sent.created,
    notified: sent.created && sent.notified,
  }
  if (!sent.created && !sent.changed) return answer

  queueThread(ctx, channelId, sent.rootId ?? sent.id)
  if (sent.waits) ctx.defer(() => nudgeWaitingIn(ctx, [channelId]))
  if (sent.created) {
    await ctx.db
      .update(a)
      .set({ lastPostedAt: new Date() })
      .where(
        and(
          eq(a.tenantId, ctx.tenantId),
          eq(a.id, app.id),
          or(isNull(a.lastPostedAt), lt(a.lastPostedAt, sql`now() - interval '1 minute'`))
        )
      )
    queuePush(ctx, channelId, sent.id)
    nudgeMentioned(ctx, sent.reached)
    ctx.defer(() =>
      sent.rootId
        ? nudgeMessages(ctx, sent.channel)
        : nudgeArrived(
            ctx,
            sent.channel,
            { seq: sent.seq, rev: sent.rev, authorId: app.id },
            sendsMessages(sent.channel) ? asPosted(ctx, channelId, sent.id) : undefined
          )
    )
  } else {
    nudgeMentioned(ctx, sent.lost)
    const { channel, rev, touched } = sent
    ctx.defer(() =>
      nudgeChanged(
        ctx,
        channel,
        rev,
        editOf,
        touched || !sendsMessages(channel) ? undefined : asPosted(ctx, channelId, sent.id)
      )
    )
  }
  return answer
}

export const postAsApp = async (ctx: AppCtx, app: FoundApp, post: Written): Promise<Posted> =>
  (await send(ctx, app, post)) as Posted

/** To every channel it was given: a webhook address names none. One that refuses stops no other; 403 when all do. */
export async function postToEach(
  ctx: AppCtx,
  app: FoundApp,
  post: Written,
  from?: FromService
): Promise<void> {
  const channels = await channelsOf(ctx.db, app)
  let taken = 0
  for (const { id } of channels) {
    try {
      await send(ctx, app, { ...post, channel: id }, from)
      taken++
    } catch (error) {
      if (!(error instanceof ForbiddenError)) throw error
    }
  }
  if (!taken) throw refused()
}

/** The app's own, by its `key`. Nothing where there is none. Its `key` may then be used again. */
export async function deleteAsApp(
  ctx: AppCtx,
  app: FoundApp,
  key: string,
  asked: string | undefined
): Promise<void> {
  const channelId = await channelFor(ctx, app, asked)
  const erased = await transaction(ctx.db, async tx => {
    await lockFor(tx, app, channelId)
    const found = await ownMessage(tx, app, channelId, key)
    return found ? eraseReportedMessage(tx, ctx, channelId, found.id) : null
  })
  if (erased) await afterErase(ctx, erased)
}
