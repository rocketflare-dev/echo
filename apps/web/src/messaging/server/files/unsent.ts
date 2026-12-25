/**
 * Uploads never put in a message are deleted after `UNSENT_FILE_HOURS`. The bytes go first, with
 * the rows locked: a failure leaves the rows for the next run, and a send that raced is refused.
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import { perTenantTask } from '@rocketflare/kit-sdk/jobs'
import { files } from '@rocketflare/kit-sdk/schema-symbols'
import { UNSENT_FILE_HOURS } from '@rocketflare/shared/files/index'
import { and, eq, inArray, isNull, lt } from 'drizzle-orm'
import { messagingFiles } from '../../db/schema'
import { deleteStored } from './thumbnail'

/** One run's worth; the rest wait an hour. */
const BATCH = 500

export const deleteUnsentFiles = perTenantTask('messaging.delete-unsent-files', async ctx => {
  const cutoff = new Date(Date.now() - UNSENT_FILE_HOURS * 60 * 60 * 1000)
  await transaction(ctx.db, async tx => {
    const stale = await tx
      .select({ id: messagingFiles.fileId, key: files.key })
      .from(messagingFiles)
      .innerJoin(files, and(eq(files.id, messagingFiles.fileId), eq(files.tenantId, ctx.tenantId)))
      .where(
        and(
          eq(messagingFiles.tenantId, ctx.tenantId),
          isNull(messagingFiles.messageId),
          lt(messagingFiles.createdAt, cutoff)
        )
      )
      .limit(BATCH)
      .for('update')
    if (!stale.length) return
    await deleteStored(
      ctx.storage(),
      stale.map(file => file.key)
    )
    await tx.delete(files).where(
      and(
        eq(files.tenantId, ctx.tenantId),
        inArray(
          files.id,
          stale.map(file => file.id)
        )
      )
    )
  })
})
