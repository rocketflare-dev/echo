/**
 * What a change to a conversation means for what Echo found in it (`@rocketflare/shared/signals-reading`). `forget…` and
 * `noteNoticedEdit` run in the transaction that makes the change; the reading itself is a job's (`job.ts`).
 */
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { QUIET_MINUTES, UNREAD_MAX } from '@rocketflare/shared/pause-reading/index'
import { NOTICE_JOB, type NoticePayload } from '@rocketflare/shared/signals-reading/index'
import { and, eq, inArray, isNull, type SQL } from 'drizzle-orm'
import { type MessagingMessageRow, messagingDecisions, messagingHomeItems } from '../../db/schema'
import type { Db } from '../store'
import { holdPerson } from './locks'
import { lockMarksOf, rewind } from './marks'

const h = messagingHomeItems
const d = messagingDecisions

/** The kinds reading makes. The others have a row only once the person is done with one. */
export const READ_KINDS = ['promise', 'waiting', 'asked'] as const

/** What went, for whom to tell after the commit (`nudge.ts`). */
export interface Gone {
  userIds: string[]
  decisions: boolean
}

type Changed = Pick<MessagingMessageRow, 'id' | 'channelId' | 'rootId' | 'seq'>

async function forget(
  tx: Db,
  tenantId: string,
  { id, channelId }: Changed,
  only: { items?: SQL; decisions?: SQL } = {}
): Promise<Gone> {
  const items = await tx
    .delete(h)
    .where(
      and(
        eq(h.tenantId, tenantId),
        eq(h.channelId, channelId),
        eq(h.messageId, id),
        // Every person's: the message is what changed.
        only.items
      )
    )
    .returning({ userId: h.userId })
  const decisions = await tx
    .delete(d)
    .where(
      and(eq(d.tenantId, tenantId), eq(d.channelId, channelId), eq(d.messageId, id), only.decisions)
    )
    .returning({ id: d.id })
  return { userIds: [...new Set(items.map(one => one.userId))], decisions: decisions.length > 0 }
}

/** A deleted message: all that was found in it goes, whatever a person has done with it. */
export async function forgetNoticed(
  tx: Db,
  { tenantId }: Pick<RequestCtx, 'tenantId'>,
  message: Changed
): Promise<Gone> {
  await lockMarksOf(tx, tenantId, message.channelId, message)
  return forget(tx, tenantId, message)
}

/**
 * An edited message: what was found in it goes, unless a person has dealt with it, and its place is read again from
 * there. Not when more than one stretch was said since: a typo put right in an old message is not worth all of that.
 */
export async function noteNoticedEdit(
  tx: Db,
  { tenantId }: Pick<RequestCtx, 'tenantId'>,
  message: Changed
): Promise<Gone & { again: NoticePayload[] }> {
  const { channelId } = message
  const marks = await lockMarksOf(tx, tenantId, channelId, message)
  const gone = await forget(tx, tenantId, message, {
    items: and(isNull(h.doneAt), inArray(h.kind, READ_KINDS)),
    decisions: eq(d.state, 'suggested'),
  })
  const again: NoticePayload[] = []
  for (const mark of marks) {
    // Its thread is read again from the start: the original is its first line.
    const own = mark.placeId === message.id
    if (await rewind(tx, mark, own ? 0 : message.seq - 1, UNREAD_MAX))
      again.push({ channelId, rootId: mark.placeId === channelId ? null : mark.placeId })
  }
  return { ...gone, again }
}

/** Somebody is no longer in the conversation: what was found there for them goes, after their membership and in its transaction. */
export async function forgetNoticedFor(
  tx: Db,
  tenantId: string,
  channelId: string,
  userId: string
): Promise<boolean> {
  await holdPerson(tx, tenantId, userId)
  const gone = await tx
    .delete(h)
    .where(
      and(
        eq(h.tenantId, tenantId),
        eq(h.userId, userId),
        eq(h.channelId, channelId),
        inArray(h.kind, READ_KINDS)
      )
    )
    .returning({ messageId: h.messageId })
  return gone.length > 0
}

/** After the commit. A failure is logged, never the sender's problem: the hourly sweep finds it. */
export function queueNotice(
  ctx: PersonCtx,
  place: NoticePayload,
  when: 'pause' | 'now' | null
): void {
  if (!when) return
  ctx.defer(() =>
    ctx.enqueue(
      { type: NOTICE_JOB, payload: place },
      when === 'pause' ? { delaySeconds: QUIET_MINUTES * 60 } : undefined
    )
  )
}
