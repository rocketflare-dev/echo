/** A message's files: attached when it is sent, read with it, removed when it is deleted. */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { files } from '@rocketflare/kit-sdk/schema-symbols'
import type { MessageFile } from '@rocketflare/shared/files/index'
import { DELETE_FILES_JOB } from '@rocketflare/shared/messaging/index'
import { and, asc, eq, exists, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { messagingFiles } from '../../db/schema'
import type { Db } from '../store'
import { deleteStored } from './thumbnail'

/**
 * Put the caller's own unsent uploads to this channel in the message, in the order given. One that
 * is not all of those refuses the whole send: the transaction rolls back.
 */
export async function attachFiles(
  tx: Db,
  ctx: RequestCtx,
  channelId: string,
  messageId: string,
  fileIds: string[]
): Promise<void> {
  const places = fileIds.map((id, i) => sql`when ${id}::uuid then ${sql.raw(String(i))}`)
  const attached = await tx
    .update(messagingFiles)
    .set({
      messageId,
      position: sql`case ${messagingFiles.fileId} ${sql.join(places, sql` `)} end`,
    })
    .where(
      and(
        eq(messagingFiles.tenantId, ctx.tenantId),
        eq(messagingFiles.channelId, channelId),
        inArray(messagingFiles.fileId, fileIds),
        isNull(messagingFiles.messageId),
        exists(
          tx
            .select({ id: files.id })
            .from(files)
            .where(
              and(
                eq(files.id, messagingFiles.fileId),
                eq(files.tenantId, ctx.tenantId),
                eq(files.ownerUserId, ctx.userId)
              )
            )
        )
      )
    )
    .returning({ fileId: messagingFiles.fileId })
  if (attached.length !== fileIds.length) {
    ctx.conflict(
      'A file could not be attached. Upload it to this channel again',
      'file_unavailable'
    )
  }
}

/** The files of these messages, in one query. */
export async function filesOf(
  db: Db,
  ctx: RequestCtx,
  messageIds: string[]
): Promise<Map<string, MessageFile[]>> {
  const rows = await db
    .select({
      messageId: messagingFiles.messageId,
      id: files.id,
      name: messagingFiles.name,
      contentType: files.contentType,
      sizeBytes: files.sizeBytes,
      width: messagingFiles.width,
      height: messagingFiles.height,
    })
    .from(messagingFiles)
    .innerJoin(files, and(eq(files.id, messagingFiles.fileId), eq(files.tenantId, ctx.tenantId)))
    .where(
      and(eq(messagingFiles.tenantId, ctx.tenantId), inArray(messagingFiles.messageId, messageIds))
    )
    .orderBy(asc(messagingFiles.position))
  const byMessage = new Map<string, MessageFile[]>()
  for (const { messageId, ...file } of rows) {
    if (!messageId) continue
    const list = byMessage.get(messageId) ?? []
    list.push(file)
    byMessage.set(messageId, list)
  }
  return byMessage
}

/**
 * Remove a message's file rows (`messaging_files` goes with them), so its links stop at the commit.
 * Answers the storage keys, for `deleteBytes` afterwards.
 */
export async function removeFiles(tx: Db, ctx: RequestCtx, messageId: string): Promise<string[]> {
  const removed = await tx
    .delete(files)
    .where(
      and(
        eq(files.tenantId, ctx.tenantId),
        inArray(
          files.id,
          tx
            .select({ id: messagingFiles.fileId })
            .from(messagingFiles)
            .where(
              and(
                eq(messagingFiles.tenantId, ctx.tenantId),
                eq(messagingFiles.messageId, messageId)
              )
            )
        )
      )
    )
    .returning({ key: files.key })
  return removed.map(row => row.key)
}

/** As `removeFiles`, for every file sent in a channel. */
export async function removeSentFiles(
  tx: Db,
  ctx: RequestCtx,
  channelId: string
): Promise<string[]> {
  const removed = await tx
    .delete(files)
    .where(
      and(
        eq(files.tenantId, ctx.tenantId),
        inArray(
          files.id,
          tx
            .select({ id: messagingFiles.fileId })
            .from(messagingFiles)
            .where(
              and(
                eq(messagingFiles.tenantId, ctx.tenantId),
                eq(messagingFiles.channelId, channelId),
                isNotNull(messagingFiles.messageId)
              )
            )
        )
      )
    )
    .returning({ key: files.key })
  return removed.map(row => row.key)
}

/**
 * Queue the bytes for deletion, after the commit that removed their rows. The rows are gone, so
 * nothing would find these keys again: if the queue refuses, delete them after the answer instead.
 */
export async function deleteBytes(ctx: RequestCtx, keys: string[]): Promise<void> {
  if (!keys.length) return
  try {
    await ctx.enqueue({ type: DELETE_FILES_JOB, payload: { keys } })
  } catch (err) {
    ctx.logger.warn({ err }, 'messaging: could not queue file deletion, deleting now')
    ctx.defer(async () => {
      try {
        await deleteStored(ctx.storage(), keys)
      } catch (error) {
        ctx.logger.error({ err: error, keys }, 'messaging: stored files were not deleted')
      }
    })
  }
}
