/**
 * Live updates: tell the right open tabs, and only them, to read again. Call after the transaction
 * commits. A private channel or direct message is never named to anyone outside it.
 */
import { nudge, nudgeUsers, realtimeEvent } from '@rocketflare/kit-sdk/events'
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import type { EchoStepsHint } from '@rocketflare/shared/echo-steps/index'
import { MESSAGING_GUESTS_ENTITY } from '@rocketflare/shared/guests/index'
import { type Message, messageSchema } from '@rocketflare/shared/messages/index'
import {
  type ChannelHint,
  MESSAGING_CHANNELS_ENTITY,
  MESSAGING_ECHO_STEPS_ENTITY,
  MESSAGING_MENTIONS_ENTITY,
  MESSAGING_THREADS_ENTITY,
  MESSAGING_TYPING_ENTITY,
  messagingChangesEntity,
  PUSHED_BODY_MAX,
  type ThreadReadHint,
} from '@rocketflare/shared/messaging/index'
import {
  MESSAGING_PRESENCE_ENTITY,
  type PersonPresence,
  type PresenceHint,
} from '@rocketflare/shared/presence/index'
import type { TypingHint } from '@rocketflare/shared/typing/index'
import { and, eq } from 'drizzle-orm'
import { type MessagingChannelRow, messagingChannelMembers } from '../db/schema'
import { belongsToWorkspace } from './access'
import { mayKnowOf, readsPublicChannels } from './guests/rules'

/** What a nudge needs: a request has it, and so does the job that fills in Echo's reply. */
export type Nudger = Pick<RequestCtx, 'db' | 'tenantId' | 'realtime' | 'nudge'>

function nudgePeople(ctx: Nudger, userIds: string[], entity: string, hint?: ChannelHint): void {
  if (userIds.length)
    nudgeUsers(
      ctx.realtime,
      userIds,
      realtimeEvent('entity.changed', ctx.tenantId, { entity, ...hint })
    )
}

/** The channel's people who belong to the workspace now, as reading it requires too. */
async function memberIds(
  ctx: Nudger,
  channel: Pick<MessagingChannelRow, 'id' | 'kind'>
): Promise<string[]> {
  const rows = await ctx.db
    .select({ userId: messagingChannelMembers.userId })
    .from(messagingChannelMembers)
    .innerJoin(
      tenantUsers,
      and(
        eq(tenantUsers.tenantId, messagingChannelMembers.tenantId),
        eq(tenantUsers.userId, messagingChannelMembers.userId),
        belongsToWorkspace
      )
    )
    .where(
      and(
        eq(messagingChannelMembers.tenantId, ctx.tenantId),
        eq(messagingChannelMembers.channelId, channel.id),
        // One made a guest since they joined is told nothing of a public channel.
        channel.kind === 'public' ? readsPublicChannels : undefined
      )
    )
  return rows.map(row => row.userId)
}

/** Something with a new `rev`. `list`: the channel list must show it too. */
export async function nudgeMessages(
  ctx: Nudger,
  channel: Pick<MessagingChannelRow, 'id' | 'kind'>,
  { list = false }: { list?: boolean } = {}
): Promise<void> {
  const changes = messagingChangesEntity(channel.id)
  const people = list || channel.kind !== 'public' ? await memberIds(ctx, channel) : []
  // A public channel's readers need not have joined it.
  if (channel.kind === 'public') ctx.nudge(changes)
  else nudgePeople(ctx, people, changes)
  if (list) nudgePeople(ctx, people, MESSAGING_CHANNELS_ENTITY)
}

/** Whether the message is the same for every reader, and as it was when it was saved. */
const sameForAll = (message: Message, rev: number) =>
  message.rev === rev &&
  !message.thread &&
  !message.reactions.length &&
  message.body.length <= PUSHED_BODY_MAX

/**
 * A new message in the channel itself. All the lists have to show is its number, so the tabs are told that
 * and ask for nothing. In a public channel the members are sent the message too, never the whole
 * workspace: a visiting platform admin is connected to it as well.
 */
export async function nudgeArrived(
  ctx: Nudger,
  channel: Pick<MessagingChannelRow, 'id' | 'kind'>,
  { seq, rev, authorId }: { seq: number; rev: number; authorId: string },
  /** As the API answers it. If that fails, the tabs are still told to ask. */
  answer: Promise<Message>
): Promise<void> {
  const [people, message] = await Promise.all([
    memberIds(ctx, channel),
    answer.catch(() => undefined),
  ])
  const open = channel.kind === 'public'
  const pushed = open && message && sameForAll(message, rev)
  // First, so a tab that is sent the message has it when told that something changed.
  nudgePeople(ctx, people, MESSAGING_CHANNELS_ENTITY, {
    arrived: {
      channelId: channel.id,
      seq,
      authorId,
      // The schema drops what only the author is told.
      ...(pushed && { message: messageSchema.parse(message) }),
    },
  })
  const changes = messagingChangesEntity(channel.id)
  if (!open) nudgePeople(ctx, people, changes)
  else if (!pushed) ctx.nudge(changes)
  else nudge(ctx.realtime, realtimeEvent('entity.changed', ctx.tenantId, { entity: changes, rev }))
}

/** The caller is writing: the others in the channel, never the workspace. */
export async function nudgeTyping(
  ctx: RequestCtx,
  where: Pick<TypingHint, 'channelId' | 'rootId'>,
  kind: MessagingChannelRow['kind']
): Promise<void> {
  const channel = { id: where.channelId, kind }
  const others = (await memberIds(ctx, channel)).filter(id => id !== ctx.userId)
  if (!others.length) return
  const hint: TypingHint = { ...where, person: { id: ctx.userId, name: ctx.user.name } }
  nudgeUsers(
    ctx.realtime,
    others,
    realtimeEvent('entity.changed', ctx.tenantId, { entity: MESSAGING_TYPING_ENTITY, ...hint })
  )
}

/**
 * Someone became active or away, or changed their status: everyone who may know of them. `own`: they changed
 * it themselves, so their other tabs read it again.
 */
export async function nudgePresence(
  ctx: Nudger & Pick<RequestCtx, 'userId'>,
  person: PersonPresence,
  { own = false } = {}
): Promise<void> {
  const people = await ctx.db
    .select({ userId: tenantUsers.userId })
    .from(tenantUsers)
    .where(
      and(eq(tenantUsers.tenantId, ctx.tenantId), belongsToWorkspace, mayKnowOf(ctx, person.userId))
    )
  const told = people.map(one => one.userId).filter(id => !own || id !== ctx.userId)
  const entity = MESSAGING_PRESENCE_ENTITY
  const hint: PresenceHint = { person }
  if (told.length)
    nudgeUsers(
      ctx.realtime,
      told,
      realtimeEvent('entity.changed', ctx.tenantId, { entity, ...hint })
    )
  if (own) nudgePeople(ctx, [ctx.userId], entity)
}

/** What Echo is doing, to the person who asked it and nobody else. */
export function nudgeSteps(
  ctx: Pick<Nudger, 'realtime' | 'tenantId'>,
  userId: string,
  hint: EchoStepsHint
): void {
  nudgeUsers(
    ctx.realtime,
    [userId],
    realtimeEvent('entity.changed', ctx.tenantId, { entity: MESSAGING_ECHO_STEPS_ENTITY, ...hint })
  )
}

/** A mention newly reaches these people, stops reaching them, or they have just read it. */
export function nudgeMentioned(ctx: PersonCtx, userIds: string[]): void {
  nudgePeople(ctx, userIds, MESSAGING_MENTIONS_ENTITY)
  nudgePeople(ctx, userIds, MESSAGING_CHANNELS_ENTITY)
}

/**
 * Who is in the channel changed. `alsoUserIds` are people no longer in it, whose tabs must close it.
 */
export async function nudgeMembership(
  ctx: PersonCtx,
  channel: MessagingChannelRow,
  alsoUserIds: string[] = []
): Promise<void> {
  const people = [...new Set([...(await memberIds(ctx, channel)), ...alsoUserIds])]
  nudgePeople(ctx, people, MESSAGING_CHANNELS_ENTITY)
  nudgePeople(ctx, people, messagingChangesEntity(channel.id))
}

/** The invitations waiting here changed: its people read them again, and nobody else is told. */
export async function nudgeGuests(ctx: Nudger, channel: MessagingChannelRow): Promise<void> {
  nudgePeople(ctx, await memberIds(ctx, channel), MESSAGING_GUESTS_ENTITY)
}

/** The caller's own tabs. `read`: how far they have now read a channel, and nothing else moved. */
export function nudgeOwnChannels(ctx: RequestCtx, read?: { channelId: string; seq: number }): void {
  nudgePeople(ctx, [ctx.userId], MESSAGING_CHANNELS_ENTITY, read && { read })
}

/** The caller's own devices: they have read a thread up to here. */
export function nudgeThreadRead(ctx: RequestCtx, hint: ThreadReadHint): void {
  nudgeUsers(
    ctx.realtime,
    [ctx.userId],
    realtimeEvent('entity.changed', ctx.tenantId, { entity: MESSAGING_THREADS_ENTITY, ...hint })
  )
}
