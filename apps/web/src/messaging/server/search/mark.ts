/** Marking a thread as changed since it was last indexed, and queueing the job that indexes it. */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { INDEX_THREAD_JOB } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { messagingMessages } from '../../db/schema'
import { type Db, inChannel } from '../store'

/** In the transaction of the change; `rev` is the one the change took. */
export async function markThreadDue(
  tx: Db,
  ctx: RequestCtx,
  channelId: string,
  rootId: string,
  rev: number
): Promise<void> {
  await tx
    .update(messagingMessages)
    .set({ indexDueRev: rev })
    .where(and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.id, rootId)))
}

/** After the commit. A failure is logged, never the sender's problem: the hourly sweep finds the mark. */
export function queueThread(ctx: RequestCtx, channelId: string, rootId: string): void {
  ctx.defer(() => ctx.enqueue({ type: INDEX_THREAD_JOB, payload: { channelId, rootId } }))
}
