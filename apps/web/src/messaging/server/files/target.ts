/**
 * The upload target for a file shared in a channel. The kit's upload service signs the URL, checks
 * size and type against what was declared, and calls `confirm` once the bytes are stored.
 */
import { isInlineMimeType } from '@rocketflare/kit-contracts/files'
import { transaction } from '@rocketflare/kit-sdk/db'
import {
  type PluginConfirmedUpload,
  type PluginUploadTarget,
  recordStoredFile,
} from '@rocketflare/kit-sdk/uploads'
import {
  isInlineImage,
  MESSAGE_FILE_MAX_BYTES,
  MESSAGE_FILE_TARGET,
  type MessageFile,
  type MessageFileFields,
  messageFileFieldsSchema,
} from '@rocketflare/shared/files/index'
import { MESSAGING_CHANNEL_SUBJECT, MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { messagingFiles } from '../../db/schema'
import { joinedChannel } from '../access'
import { refuseClosedDirectMessage } from '../blocking/rules'
import { requireMayUpload } from '../community/limits'
import { messageFileOwner } from './access'
import { isWhatItSays } from './sniff'
import { makeThumbnail } from './thumbnail'

/**
 * The type to record, which decides how `/api/files/:id` serves it. Only a true inline image is
 * shown. What else the kit would show inline (a PDF), and an image that is not one, is recorded as
 * plain bytes, so it downloads.
 */
async function servedType({ storage, key, contentType }: PluginConfirmedUpload): Promise<string> {
  const shown = isInlineImage(contentType)
    ? await isWhatItSays(storage, key, contentType)
    : !isInlineMimeType(contentType)
  return shown ? contentType : 'application/octet-stream'
}

export const messageFileTarget: PluginUploadTarget<MessageFileFields> = {
  id: MESSAGE_FILE_TARGET,
  permission: { action: 'create', subject: MESSAGING_CHANNEL_SUBJECT },
  maxBytes: MESSAGE_FILE_MAX_BYTES,
  fields: messageFileFieldsSchema,
  owner: messageFileOwner,

  async prepare(ctx, { uploadId, fields }) {
    const { channel, membership } = await joinedChannel(ctx, fields.channelId)
    requireMayUpload(ctx, channel, membership)
    await refuseClosedDirectMessage(ctx.db, ctx, channel)
    // Ids only: the key travels in the deletion job, and a file's name is content.
    const key = `tenants/${ctx.tenantId}/${MESSAGING_ID}/${uploadId}`
    return { key, state: { ...fields } }
  },

  async confirm(ctx, upload) {
    const { channelId, name, width, height } = messageFileFieldsSchema.parse(upload.state)
    // Asked again: they may have left, been blocked or had files stopped while the bytes were on their way.
    const { channel, membership } = await joinedChannel(ctx, channelId)
    requireMayUpload(ctx, channel, membership)
    await refuseClosedDirectMessage(ctx.db, ctx, channel)
    const contentType = await servedType(upload)
    const size = isInlineImage(contentType)
      ? { width: width ?? null, height: height ?? null }
      : { width: null, height: null }

    // One transaction: a `files` row is never left without the row that says who may read it.
    const row = await transaction(ctx.db, async tx => {
      const file = await recordStoredFile(tx, upload.storage, {
        tenantId: ctx.tenantId,
        ownerUserId: ctx.userId,
        scope: MESSAGE_FILE_TARGET,
        key: upload.key,
        // The person's own name, not the sanitised one, so a download is saved under it.
        filename: name,
        contentType,
        sizeBytes: upload.size,
      })
      await tx
        .insert(messagingFiles)
        .values({ fileId: file.id, tenantId: ctx.tenantId, channelId, name, ...size })
      return file
    })
    // Before the message is sent, or everyone reading the channel would ask for it to be made at once.
    ctx.defer(async () => {
      await makeThumbnail(ctx, upload.storage, row)
    })
    const body: MessageFile = {
      id: row.id,
      name,
      contentType: row.contentType,
      sizeBytes: row.sizeBytes,
      ...size,
    }
    return { body }
  },
}
