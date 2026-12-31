/**
 * Live updates: tell the right open tabs, and only them, to read again. Call after the transaction
 * commits. A private channel or direct message is never named to anyone outside it.
 */
import { nudge, nudgeUsers, realtimeEvent } from '@rocketflare/kit-sdk/events'
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { MESSAGING_COMMUNITY_ENTITY } from '@rocketflare/shared/community/index'
import type { EchoStepsHint } from '@rocketflare/shared/echo-steps/index'
import { GUEST_ROLE, isGuestRole, MESSAGING_GUESTS_ENTITY } from '@rocketflare/shared/guests/index'
import { type Message, messageSchema } from '@rocketflare/shared/messages/index'
import {
  type ChangedHint,
  type ChangesHint,
  type ChannelHint,
  changedHintSchema,
  MESSAGING_CHANGED_ENTITY,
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
import { openToMembers } from './community/open'
import { mayBeToldAbout } from './guests/rules'

/** What a nudge needs: a request has it, and so does the job that fills in Echo's reply. */
export type Nudger = Pick<RequestCtx, 'db' | 'tenantId' | 'realtime' | 'nudge'>

function nudgePeople(
  ctx: Nudger,
  userIds: string[],
  entity: string,
  hint?: ChannelHint | ChangesHint | ChangedHint
): void {
  if (userIds.length)
    nudgeUsers(
      ctx.realtime,
      userIds,
      realtimeEvent('entity.changed', ctx.tenantId, { entity, ...hint })
    )
}

/** The channel's people who belong to the workspace now, as reading it requires too. */
async function membersNow(
  ctx: Nudger,
  channel: Pick<MessagingChannelRow, 'id'>,
  { guestsAlone = false }: { guestsAlone?: boolean } = {}
): Promise<{ userId: string; role: string }[]> {
  return ctx.db
    .select({ userId: messagingChannelMembers.userId, role: tenantUsers.role })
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
        guestsAlone ? eq(tenantUsers.role, GUEST_ROLE) : undefined
      )
    )
}

const idsOf = (people: { userId: string }[]) => people.map(one => one.userId)
const guestIdsOf = (people: { userId: string; role: string }[]) =>
  idsOf(people.filter(one => isGuestRole(one.role)))
const colleagueIdsOf = (people: { userId: string; role: string }[]) =>
  idsOf(people.filter(one => !isGuestRole(one.role)))

const memberIds = async (ctx: Nudger, channel: Pick<MessagingChannelRow, 'id'>) =>
  idsOf(await membersNow(ctx, channel))

type Told = Pick<MessagingChannelRow, 'id' | 'kind' | 'isCommunity'>

/**
 * Whoever reads the channel. A public or community channel's readers need not have joined it, so the whole
 * workspace is told. A guest hears no such event, so those in the channel are told by name, and those outside it
 * nothing.
 */
function tellReaders(
  ctx: Nudger,
  channel: Told,
  entity: string,
  /** Those in it. Of a public channel its guests are enough. */
  people: { userId: string; role: string }[],
  /** The `rev` of a message they were sent. A guest was not, so is given none to take it for. */
  sent?: ChangesHint
): void {
  nudgePeople(ctx, guestIdsOf(people), entity)
  if (!openToMembers(channel)) nudgePeople(ctx, colleagueIdsOf(people), entity, sent)
  else if (sent)
    nudge(ctx.realtime, realtimeEvent('entity.changed', ctx.tenantId, { entity, ...sent }))
  else ctx.nudge(entity)
}

/** `tellReaders` for a channel whose people are not in hand. */
export async function nudgeReaders(ctx: Nudger, channel: Told, entity: string): Promise<void> {
  const people = await membersNow(ctx, channel, { guestsAlone: channel.kind === 'public' })
  tellReaders(ctx, channel, entity, people)
}

/** Something with a new `rev`. `list`: the channel list must show it too. */
export async function nudgeMessages(
  ctx: Nudger,
  channel: Told,
  { list = false }: { list?: boolean } = {}
): Promise<void> {
  const guestsAlone = !list && channel.kind === 'public'
  const people = await membersNow(ctx, channel, { guestsAlone })
  tellReaders(ctx, channel, messagingChangesEntity(channel.id), people)
  if (list) nudgePeople(ctx, idsOf(people), MESSAGING_CHANNELS_ENTITY)
}

/** Whether the message is the same for every reader, and as it was when it was saved. */
const sameForAll = (message: Message, rev: number) =>
  message.rev === rev &&
  !message.thread &&
  !message.reactions.length &&
  message.body.length <= PUSHED_BODY_MAX

/** A community channel's message is never sent with its nudge: it names people a guest may not know of. */
export const sendsMessages = (channel: Told): boolean => !channel.isCommunity

/**
 * A new message in the channel itself. All the lists have to show is its number, so the tabs are told that
 * and ask for nothing. The members are sent the message too, never the whole workspace: a visiting platform
 * admin is connected to it as well. Nor its guests: it names people they may not know of. Who the members are is
 * read here, after the message was saved: whoever is sent it was in the channel when it was written.
 */
export async function nudgeArrived(
  ctx: Nudger,
  channel: Told,
  { seq, rev, authorId }: { seq: number; rev: number; authorId: string },
  /** As the API answers it. If that fails, the tabs are still told to ask. */
  answer?: Promise<Message | undefined>
): Promise<void> {
  const [members, message] = await Promise.all([
    membersNow(ctx, channel),
    answer?.catch(() => undefined),
  ])
  const pushed = sendsMessages(channel) && message && sameForAll(message, rev)
  // First, so a tab that is sent the message has it when told that something changed.
  const arrived = { channelId: channel.id, seq, authorId }
  nudgePeople(ctx, guestIdsOf(members), MESSAGING_CHANNELS_ENTITY, { arrived })
  nudgePeople(
    ctx,
    colleagueIdsOf(members),
    MESSAGING_CHANNELS_ENTITY,
    // The schema drops what only the author is told.
    { arrived: { ...arrived, ...(pushed && { message: messageSchema.parse(message) }) } }
  )
  tellReaders(
    ctx,
    channel,
    messagingChangesEntity(channel.id),
    members,
    pushed ? { rev } : undefined
  )
}

/** What an edit changed, for `nudgeChanged`. */
export const editOf = ({ body, card, editedAt, mentions }: Message): ChangedHint['change'] => ({
  edit: { body, card, editedAt, mentions },
})

/**
 * An edit or a reaction of this `rev`, sent to the channel's members as `nudgeArrived` sends a message, and to no
 * guest. Told only that there is one: a community channel, a long text, or a message that has changed again since.
 */
export async function nudgeChanged(
  ctx: Nudger,
  channel: Told,
  rev: number,
  changeOf: (message: Message) => ChangedHint['change'],
  /** As the API answers it. If that fails, or there is none, the tabs are told to ask. */
  answer?: Promise<Message | undefined>
): Promise<void> {
  const [members, message] = await Promise.all([
    membersNow(ctx, channel),
    answer?.catch(() => undefined),
  ])
  const change = message?.rev === rev ? changeOf(message) : undefined
  const pushed =
    sendsMessages(channel) &&
    message &&
    change &&
    !('edit' in change && change.edit.body.length > PUSHED_BODY_MAX)
  if (pushed) {
    const hint = { channelId: channel.id, messageId: message.id, rev, change }
    // The schema drops what only one reader is told.
    nudgePeople(
      ctx,
      colleagueIdsOf(members),
      MESSAGING_CHANGED_ENTITY,
      changedHintSchema.parse(hint)
    )
  }
  tellReaders(
    ctx,
    channel,
    messagingChangesEntity(channel.id),
    members,
    pushed ? { rev } : undefined
  )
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
 * Someone became active or away, or changed their status: everyone who is told such things of them. `own`: they changed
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
      and(
        eq(tenantUsers.tenantId, ctx.tenantId),
        belongsToWorkspace,
        mayBeToldAbout(ctx, person.userId)
      )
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
export function nudgeMentioned(ctx: Nudger, userIds: string[]): void {
  nudgePeople(ctx, userIds, MESSAGING_MENTIONS_ENTITY)
  nudgePeople(ctx, userIds, MESSAGING_CHANNELS_ENTITY)
}

/**
 * Who is in the channel changed. `goneIds` are people no longer in it. Those who may not read it from outside,
 * which is everyone of a private one and a guest (`areGuests`) of any, are told to drop what they hold of it.
 */
export async function nudgeMembership(
  ctx: PersonCtx,
  channel: MessagingChannelRow,
  goneIds: string[] = [],
  { areGuests = false }: { areGuests?: boolean } = {}
): Promise<void> {
  const members = await memberIds(ctx, channel)
  const people = [...new Set([...members, ...goneIds])]
  const shutOut =
    openToMembers(channel) && !areGuests ? [] : goneIds.filter(id => !members.includes(id))
  nudgePeople(ctx, shutOut, MESSAGING_CHANNELS_ENTITY, { removed: { channelId: channel.id } })
  nudgePeople(
    ctx,
    people.filter(id => !shutOut.includes(id)),
    MESSAGING_CHANNELS_ENTITY
  )
  nudgePeople(ctx, people, messagingChangesEntity(channel.id))
  if (channel.isCommunity) nudgePeople(ctx, people, MESSAGING_COMMUNITY_ENTITY)
}

/**
 * A guest came to a public channel or left it. Its head says how many read it, to colleagues who only read it
 * too; its own people are told by `nudgeMembership`.
 */
export function nudgeGuestsPresent(ctx: Nudger, channel: MessagingChannelRow): void {
  if (channel.kind === 'public') ctx.nudge(MESSAGING_CHANNELS_ENTITY)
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
