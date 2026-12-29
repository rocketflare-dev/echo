/** A channel's settings, and who may change them: the rules in `@rocketflare/shared/channel-settings`. */
import { isUniqueViolation, transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import {
  type ChannelSettings,
  channelPictureUrl,
  type UpdateChannel,
} from '@rocketflare/shared/channel-settings/index'
import { isGuestRole } from '@rocketflare/shared/guests/index'
import { MESSAGING_CHANNELS_ENTITY } from '@rocketflare/shared/messaging/index'
import { and, eq, isNull } from 'drizzle-orm'
import { type MessagingChannelRow, messagingChannels, messagingMessages } from '../../db/schema'
import { type ChannelAccess, readableChannel } from '../access'
import { nameIsTaken } from '../community/names'
import { openToMembers } from '../community/open'
import { refuseGuest } from '../guests/rules'
import { nudgeMembership } from '../nudges'
import { inChannel, lockChannel, takeNext, workspaceRole } from '../store'
import { refuseDirectMessage, removersOf } from './service'

const GUESTS_EDIT_NOTHING = 'Guests cannot change a channel'

/** What the caller may change here. */
async function rightsIn(ctx: RequestCtx, { channel, membership }: ChannelAccess) {
  const role = await workspaceRole(ctx.db, ctx)
  if (isGuestRole(role)) return { canEdit: false, canChangePicture: false, canSetStarting: false }
  const runs = role === 'owner' || role === 'admin'
  const canEdit = openToMembers(channel)
    ? runs || channel.createdByUserId === ctx.userId
    : membership !== null && (await removersOf(ctx, [channel])).get(channel.id) === ctx.userId
  return {
    canEdit,
    // `readableChannel` has let nobody past who is outside a private channel, an owner included.
    canChangePicture: canEdit || role === 'owner',
    canSetStarting: runs && channel.kind === 'public',
  }
}

/** The channel, for someone who may change its picture: else 404 or 403. */
export async function picturableChannel(ctx: RequestCtx, channelId: string) {
  refuseGuest(ctx, GUESTS_EDIT_NOTHING)
  const access = await readableChannel(ctx, channelId)
  refuseDirectMessage(ctx, access.channel)
  const rights = await rightsIn(ctx, access)
  if (!rights.canChangePicture)
    ctx.forbidden('You cannot change this channel', 'cannot_edit_channel')
  return access.channel
}

const toSettings = (
  channel: MessagingChannelRow,
  rights: Awaited<ReturnType<typeof rightsIn>>
): ChannelSettings => ({
  id: channel.id,
  name: channel.name ?? '',
  echoContext: channel.echoContext,
  isStarting: channel.isStarting,
  pictureUrl: channel.pictureFileId ? channelPictureUrl(channel.id, channel.pictureFileId) : null,
  ...rights,
})

/** Its name or picture changed: everyone in it, and for a public or community one whoever has Browse open. */
export async function nudgeSettings(ctx: RequestCtx, channel: MessagingChannelRow): Promise<void> {
  await nudgeMembership(ctx, channel)
  if (openToMembers(channel)) ctx.nudge(MESSAGING_CHANNELS_ENTITY)
}

export async function getSettings(ctx: RequestCtx, channelId: string): Promise<ChannelSettings> {
  const access = await readableChannel(ctx, channelId)
  refuseDirectMessage(ctx, access.channel)
  return toSettings(access.channel, await rightsIn(ctx, access))
}

export async function updateChannel(
  ctx: RequestCtx,
  channelId: string,
  { name, echoContext, isStarting }: UpdateChannel
): Promise<ChannelSettings> {
  refuseGuest(ctx, GUESTS_EDIT_NOTHING)
  const access = await readableChannel(ctx, channelId)
  const { channel } = access
  refuseDirectMessage(ctx, channel)
  const rights = await rightsIn(ctx, access)
  if ((name !== undefined || echoContext !== undefined) && !rights.canEdit)
    ctx.forbidden('You cannot change this channel', 'cannot_edit_channel')
  if (isStarting !== undefined && !rights.canSetStarting) {
    if (rights.canEdit && channel.kind !== 'public')
      ctx.conflict('Only a public channel can be a starting channel', 'starting_needs_public')
    ctx.forbidden('Only owners and admins choose the starting channels', 'cannot_set_starting')
  }

  const saved = await transaction(ctx.db, async tx => {
    // A private channel they were taken out of meanwhile is the 404 an absent one gives.
    await lockChannel(tx, ctx, channelId)
    if (
      name !== undefined &&
      name !== channel.name &&
      openToMembers(channel) &&
      (await nameIsTaken(tx, ctx.tenantId, name, channel.id))
    )
      ctx.conflict('A public channel with this name already exists', 'channel_name_taken')
    const [row] = await tx
      .update(messagingChannels)
      .set({ name, echoContext, isStarting })
      .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channelId)))
      .returning()
    if (!row) ctx.notFound('Channel not found')
    // A public channel's threads carry its name in the index. The hourly sweep takes them in.
    if (channel.kind === 'public' && row.name !== channel.name) {
      const { rev } = await takeNext(tx, ctx, channelId)
      await tx
        .update(messagingMessages)
        .set({ indexDueRev: rev })
        .where(and(inChannel(ctx.tenantId, channelId), isNull(messagingMessages.rootId)))
    }
    return row
  }).catch(err => {
    if (isUniqueViolation(err, 'messaging_channels_public_name_key'))
      ctx.conflict('A public channel with this name already exists', 'channel_name_taken')
    throw err
  })
  if (saved.name !== channel.name) await nudgeSettings(ctx, saved)
  return toSettings(saved, rights)
}
