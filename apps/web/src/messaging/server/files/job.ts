/** `messaging.delete-files`: the bytes of files whose rows are gone. Deleting twice is harmless. */
import { type JobHandler, jobCtx } from '@rocketflare/kit-sdk/jobs'
import type { DELETE_FILES_JOB } from '@rocketflare/shared/messaging/index'
import { deleteStored } from './thumbnail'

export const handleDeleteFiles: JobHandler<typeof DELETE_FILES_JOB> = async (job, raw) => {
  const ctx = jobCtx(raw)
  // The payload names no organisation; the producer's stamp does, and no input can write it.
  const tenantId = job.actor?.kind === 'person' ? job.actor.tenantId : null
  const prefix = `tenants/${tenantId}/messaging/`
  const keys = job.payload.keys.filter(
    key => tenantId && key.startsWith(prefix) && !key.split('/').includes('..')
  )
  if (keys.length < job.payload.keys.length) {
    ctx.logger.error(
      { tenantId, refused: job.payload.keys.length - keys.length },
      'messaging: refused to delete keys outside the organisation’s prefix'
    )
  }
  if (keys.length) await deleteStored(ctx.storage(), keys)
}
