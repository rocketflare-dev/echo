/** Marking a thread as changed since it was last indexed, and queueing the job that indexes it. */
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { INDEX_THREAD_JOB } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { messagingMessages } from '../../db/schema'
import { type Db, inChannel } from '../store'

/** In the transaction of the change; `rev` is the one the change took. */
export async function markThreadDue(
  tx: Db,
  ctx: Pick<RequestCtx, 'tenantId'>,
  channelId: string,
  rootId: string,
  rev: number
): Promise<void> {
  await tx
    .update(messagingMessages)
    .set({ indexDueRev: rev })
    .where(and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, rootId)))
}

/**
 * Each run embeds the thread's whole text again, so it waits: the first job takes in all that a lively
 * thread gained meanwhile, and the later ones find no mark. Search reads marked threads itself, so nothing
 * is missing until then.
 */
export const INDEX_DELAY_SECONDS = 30

/** After the commit. A failure is logged, never the sender's problem: the hourly sweep finds the mark. */
export function queueThread(
  ctx: Pick<PersonCtx, 'defer' | 'enqueue'>,
  channelId: string,
  rootId: string
): void {
  ctx.defer(() =>
    ctx.enqueue(
      { type: INDEX_THREAD_JOB, payload: { channelId, rootId } },
      { delaySeconds: INDEX_DELAY_SECONDS }
    )
  )
}
