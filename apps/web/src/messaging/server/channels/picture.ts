/**
 * A channel's picture (`@rocketflare/shared/channel-settings`): uploaded through the kit, kept with a small
 * square copy, and read by whoever may read the channel, through the route here alone.
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { files } from '@rocketflare/kit-sdk/schema-symbols'
import type { StorageService } from '@rocketflare/kit-sdk/types'
import { type PluginUploadTarget, recordStoredFile } from '@rocketflare/kit-sdk/uploads'
import {
  CHANNEL_PICTURE_MAX_BYTES,
  CHANNEL_PICTURE_TARGET,
  type ChannelPicture,
  type ChannelPictureFields,
  channelPictureFieldsSchema,
  channelPictureUrl,
} from '@rocketflare/shared/channel-settings/index'
import { isInlineImage } from '@rocketflare/shared/files/index'
import { MESSAGING_CHANNEL_SUBJECT, MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { type MessagingChannelRow, messagingChannels } from '../../db/schema'
import { readableChannel } from '../access'
import { deleteBytes } from '../files/service'
import { isWhatItSays } from '../files/sniff'
import { type Shown, squareKey } from '../files/thumbnail'
import { lockChannel } from '../store'
import { nudgeSettings, picturableChannel } from './settings'

const SQUARE = { width: 256, height: 256, fit: 'cover' } as const
const SQUARE_TYPE = 'image/webp'

/** Keep the small square. If it cannot be made, the picture itself is shown. */
async function makeSquare(ctx: RequestCtx, storage: StorageService, key: string): Promise<void> {
  const images = ctx.env.IMAGES as ImagesBinding | undefined
  if (!images) return
  try {
    const original = await storage.get(key)
    if (!original) return
    const result = await images
      .input(original.body)
      .transform(SQUARE)
      .output({ format: SQUARE_TYPE, quality: 85 })
    await storage.put(squareKey(key), await result.response().arrayBuffer(), {
      contentType: SQUARE_TYPE,
    })
  } catch (err) {
    ctx.logger.warn({ err }, 'messaging: a channel picture could not be made small')
  }
}

/** Put this picture, or none, on the channel, and delete the one it had: its row now, its bytes after. */
async function setPicture(
  ctx: RequestCtx,
  channelId: string,
  record: (tx: Parameters<Parameters<typeof transaction>[1]>[0]) => Promise<string | null>
): Promise<MessagingChannelRow> {
  const { row, keys } = await transaction(ctx.db, async tx => {
    await lockChannel(tx, ctx, channelId)
    const where = and(
      eq(messagingChannels.tenantId, ctx.tenantId),
      eq(messagingChannels.id, channelId)
    )
    // Read under the lock, so of two changes at once each deletes the one before it.
    const [before] = await tx
      .select({ id: messagingChannels.pictureFileId })
      .from(messagingChannels)
      .where(where)
    const pictureFileId = await record(tx)
    const [row] = await tx.update(messagingChannels).set({ pictureFileId }).where(where).returning()
    if (!row) ctx.notFound('Channel not found')
    const gone = before?.id
      ? await tx
          .delete(files)
          .where(and(eq(files.tenantId, ctx.tenantId), eq(files.id, before.id)))
          .returning({ key: files.key })
      : []
    return { row, keys: gone.map(file => file.key) }
  })
  await deleteBytes(ctx, keys)
  await nudgeSettings(ctx, row)
  return row
}

export const channelPictureTarget: PluginUploadTarget<ChannelPictureFields> = {
  id: CHANNEL_PICTURE_TARGET,
  permission: { action: 'create', subject: MESSAGING_CHANNEL_SUBJECT },
  maxBytes: CHANNEL_PICTURE_MAX_BYTES,
  fields: channelPictureFieldsSchema,
  // Read through `openPicture` alone, which asks who may read the channel.
  owner: {
    canRead: async () => false,
    deleteRefusal: {
      message: 'Remove the picture in the channel’s settings instead',
      code: 'owned_by_channel',
    },
  },

  async prepare(ctx, { uploadId, fields }) {
    await picturableChannel(ctx, fields.channelId)
    return { key: `tenants/${ctx.tenantId}/${MESSAGING_ID}/${uploadId}`, state: { ...fields } }
  },

  async confirm(ctx, { key, size, contentType, storage, state }) {
    const { channelId } = channelPictureFieldsSchema.parse(state)
    // Asked again: the right may have gone while the bytes were on their way.
    await picturableChannel(ctx, channelId)
    if (!isInlineImage(contentType) || !(await isWhatItSays(storage, key, contentType)))
      ctx.badRequest('Choose a PNG, JPEG, GIF or WebP picture', 'not_a_picture')
    await makeSquare(ctx, storage, key)
    const row = await setPicture(ctx, channelId, async tx => {
      const file = await recordStoredFile(tx, storage, {
        tenantId: ctx.tenantId,
        ownerUserId: ctx.userId,
        scope: CHANNEL_PICTURE_TARGET,
        key,
        filename: 'channel-picture',
        contentType,
        sizeBytes: size,
      })
      return file.id
    })
    const body: ChannelPicture = {
      pictureUrl: channelPictureUrl(channelId, row.pictureFileId ?? ''),
    }
    return { body }
  },
}

export async function removePicture(ctx: RequestCtx, channelId: string): Promise<void> {
  const channel = await picturableChannel(ctx, channelId)
  if (channel.pictureFileId) await setPicture(ctx, channelId, async () => null)
}

/** For whoever may read the channel now; else the 404 an absent one gives. */
export async function openPicture(ctx: RequestCtx, channelId: string): Promise<Shown> {
  const { channel } = await readableChannel(ctx, channelId)
  if (!channel.pictureFileId) ctx.notFound('Picture not found')
  const file = await pictureFile(ctx.db, ctx.tenantId, channel.pictureFileId)
  const shown = file ? await pictureBytes(ctx.storage(), file) : null
  return shown ?? ctx.notFound('Picture not found')
}

/** Reading a picture asks nothing of who reads: `openPicture` and the channel's public page do that first. */
export async function pictureFile(
  db: RequestCtx['db'],
  tenantId: string,
  fileId: string
): Promise<{ key: string; contentType: string } | null> {
  const [file] = await db
    .select({ key: files.key, contentType: files.contentType })
    .from(files)
    .where(and(eq(files.tenantId, tenantId), eq(files.id, fileId)))
  return file ?? null
}

/** The small square copy, or the picture itself where none was made; null when its bytes are gone. */
export async function pictureBytes(
  storage: StorageService,
  file: { key: string; contentType: string }
): Promise<Shown | null> {
  const small = await storage.get(squareKey(file.key))
  if (small) return { body: small.body, etag: small.etag, contentType: SQUARE_TYPE }
  const original = await storage.get(file.key)
  return original
    ? { body: original.body, etag: original.etag, contentType: file.contentType }
    : null
}
