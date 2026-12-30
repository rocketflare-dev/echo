/**
 * What a change to a public channel's messages means for the facts kept from it
 * (`@rocketflare/shared/pause-reading`). `count…`, `note…` and `forget…` run in the transaction that makes the
 * change, under the channel's lock; the reading itself is a job's (`read-chat.ts`).
 */
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { documents } from '@rocketflare/kit-sdk/schema-symbols'
import { QUIET_MINUTES, READ_CHAT_JOB, UNREAD_MAX } from '@rocketflare/shared/pause-reading/index'
import { and, eq, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingFactReading,
  messagingFactStretches,
} from '../../db/schema'
import type { Db } from '../store'

type Place = { channelId: string; rootId: string | null }

/** When a job should look, now that this many are unread: after the pause, at once, or none again. */
export function readingDue(unread: number | null): 'pause' | 'now' | null {
  // One job waits for each place: it looks again itself if somebody has spoken since.
  if (unread === 1) return 'pause'
  return unread === UNREAD_MAX ? 'now' : null
}

/** Counts a reply as unread; `lockAndTake` counts what is said outside threads. */
export async function countReply(
  tx: Db,
  { tenantId }: Pick<RequestCtx, 'tenantId'>,
  channel: Pick<MessagingChannelRow, 'id' | 'kind'>,
  rootId: string,
  seq: number
): Promise<number | null> {
  if (channel.kind !== 'public') return null
  const r = messagingFactReading
  const [row] = await tx
    .insert(r)
    .values({ tenantId, channelId: channel.id, placeId: rootId, readSeq: seq - 1, unread: 1 })
    .onConflictDoUpdate({
      target: [r.tenantId, r.channelId, r.placeId],
      set: { unread: sql`${r.unread} + 1`, lastMessageAt: sql`now()` },
    })
    .returning({ unread: r.unread })
  return row?.unread ?? null
}

/** The stretches this message was read in. */
const holding = (tenantId: string, channelId: string, messageId: string) =>
  and(
    eq(messagingFactStretches.tenantId, tenantId),
    eq(messagingFactStretches.channelId, channelId),
    sql`${messagingFactStretches.lines} @> ${JSON.stringify([{ messageId }])}::jsonb`
  )

/** An edited message: its stretches are read again after the pause. Answers whether there are any. */
export async function noteEdit(
  tx: Db,
  { tenantId }: Pick<RequestCtx, 'tenantId'>,
  channel: Pick<MessagingChannelRow, 'id' | 'kind'>,
  messageId: string,
  rev: number
): Promise<boolean> {
  if (channel.kind !== 'public') return false
  const due = await tx
    .update(messagingFactStretches)
    .set({ dueRev: rev })
    .where(holding(tenantId, channel.id, messageId))
    .returning({ id: messagingFactStretches.id })
  return due.length > 0
}

/**
 * A deleted message: what was read from it goes with it, and its words leave the stored text, where
 * spaces keep every other place as it was. What others said is read again after the pause, since it may
 * have leaned on this. The same fact from another message or a document stays.
 */
export async function forgetMessage(
  tx: Db,
  ctx: Pick<RequestCtx, 'tenantId'>,
  channel: Pick<MessagingChannelRow, 'id' | 'kind'>,
  messageId: string,
  rev: number
): Promise<boolean> {
  const { tenantId } = ctx
  if (channel.kind !== 'public') return false
  const found = await tx
    .select({
      id: messagingFactStretches.id,
      documentId: messagingFactStretches.documentId,
      lines: messagingFactStretches.lines,
    })
    .from(messagingFactStretches)
    .where(holding(tenantId, channel.id, messageId))
  if (!found.length) return false
  const { removeFactsReadAt } = await import('@rocketflare/kit-ai/knowledge/facts/given-facts')
  for (const { id, documentId, lines } of found) {
    const line = lines.find(one => one.messageId === messageId)
    if (documentId && line) {
      const { start, end } = line
      await removeFactsReadAt(tx, tenantId, documentId, line)
      await tx
        .update(documents)
        .set({
          content: sql`overlay(${documents.content} placing repeat(' ', ${end - start}::int) from ${start + 1}::int for ${end - start}::int)`,
        })
        .where(and(eq(documents.tenantId, tenantId), eq(documents.id, documentId)))
    }
    await tx
      .update(messagingFactStretches)
      .set({ dueRev: rev, lines: lines.filter(one => one.messageId !== messageId) })
      .where(and(eq(messagingFactStretches.tenantId, tenantId), eq(messagingFactStretches.id, id)))
  }
  return true
}

/** After the commit. A failure is logged, never the sender's problem: the hourly sweep finds it. */
export function queueReading(
  ctx: Pick<PersonCtx, 'defer' | 'enqueue'>,
  place: Place,
  when: 'pause' | 'now' | null
): void {
  if (!when) return
  ctx.defer(() =>
    ctx.enqueue(
      { type: READ_CHAT_JOB, payload: place },
      when === 'pause' ? { delaySeconds: QUIET_MINUTES * 60 } : undefined
    )
  )
}

/** An original is in its channel's stretch and in its thread's, each a place of its own. */
export function queueRereading(
  ctx: Pick<RequestCtx, 'defer' | 'enqueue'>,
  channelId: string,
  messageId: string,
  rootId: string | null
): void {
  if (!rootId) queueReading(ctx, { channelId, rootId: null }, 'pause')
  queueReading(ctx, { channelId, rootId: rootId ?? messageId }, 'pause')
}
