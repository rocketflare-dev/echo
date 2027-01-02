/** Who is active and what they say they are doing (`@rocketflare/shared/presence/index`). */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import {
  ACTIVE_AGAIN_MS,
  ACTIVE_MS,
  CHECK_ACTIVE_JOB,
  type OwnPresence,
  type PersonPresence,
  type Presence,
  type SetHidden,
  STATUS_EMOJI,
  type setStatusSchema,
  TOLD_MS,
} from '@rocketflare/shared/presence/index'
import { and, eq, gt, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import type { z } from 'zod'
import { messagingPresence } from '../../db/schema'
import { belongsToWorkspace, requireMemberOfRequest, requireWorkspaceMember } from '../access'
import { toldAboutTo } from '../guests/rules'
import { nudgePresence } from '../nudges'

type Row = Pick<
  typeof messagingPresence.$inferSelect,
  'userId' | 'activeUntil' | 'toldUntil' | 'statusEmoji' | 'statusText' | 'statusUntil'
>

/** One that has ended is none, though its row is still there. */
const statusOf = (row: Row, now: Date) =>
  row.statusEmoji !== null && (row.statusUntil === null || row.statusUntil > now)
    ? { emoji: row.statusEmoji, text: row.statusText ?? '', until: row.statusUntil }
    : null

/** Active for as long as the others have been told, who hear when it ends sooner. */
export const shown = (row: Row, now: Date): PersonPresence => {
  const active = row.activeUntil && row.activeUntil > now ? row.activeUntil : null
  const until = active && Math.max(active.getTime(), row.toldUntil?.getTime() ?? 0)
  return {
    userId: row.userId,
    activeFor: until ? until - now.getTime() : 0,
    status: statusOf(row, now),
  }
}

/** Look again when their time is up. After the write: if this is lost, what the others were told ends by itself. */
export function queueCheck(
  { tenantId, enqueue }: Pick<RequestCtx, 'tenantId' | 'enqueue'>,
  { userId, activeUntil, toldUntil }: Pick<Row, 'userId' | 'activeUntil' | 'toldUntil'>
): Promise<unknown> | undefined {
  if (!activeUntil || !toldUntil) return
  const delaySeconds = Math.max(1, Math.ceil((activeUntil.getTime() - Date.now()) / 1000))
  const payload = { tenantId, userId, toldUntil: toldUntil.toISOString() }
  return enqueue({ type: CHECK_ACTIVE_JOB, payload }, { delaySeconds })
}

export async function getPresence(ctx: RequestCtx): Promise<Presence> {
  requireMemberOfRequest(ctx)
  const p = messagingPresence
  const now = new Date()
  const found = await ctx.db
    .select({
      userId: p.userId,
      hidden: p.hidden,
      activeUntil: p.activeUntil,
      toldUntil: p.toldUntil,
      statusEmoji: p.statusEmoji,
      statusText: p.statusText,
      statusUntil: p.statusUntil,
    })
    .from(p)
    .innerJoin(
      tenantUsers,
      and(
        eq(tenantUsers.tenantId, p.tenantId),
        eq(tenantUsers.userId, p.userId),
        belongsToWorkspace
      )
    )
    .where(
      and(
        eq(p.tenantId, ctx.tenantId),
        toldAboutTo(ctx, p.userId),
        or(
          eq(p.userId, ctx.userId),
          gt(p.activeUntil, now),
          and(isNotNull(p.statusEmoji), or(isNull(p.statusUntil), gt(p.statusUntil, now)))
        )
      )
    )
  const own = found.find(row => row.userId === ctx.userId)
  return {
    mine: { hidden: own?.hidden ?? false, status: own ? statusOf(own, now) : null },
    items: found.map(row => shown(row, now)),
  }
}

/**
 * Written only when the time kept is about to run out, as each tab and device of theirs says it by itself, and told
 * to the others only when they were away: `./job.ts` tells them when it ends. Nothing is kept of someone who appears
 * offline.
 */
export async function sayActive(ctx: RequestCtx): Promise<void> {
  await requireWorkspaceMember(ctx)
  const p = messagingPresence
  const now = Date.now()
  const activeUntil = new Date(now + ACTIVE_MS)
  const toldUntil = new Date(now + TOLD_MS)
  const at = new Date(now).toISOString()
  const [row] = await ctx.db
    .insert(p)
    .values({ tenantId: ctx.tenantId, userId: ctx.userId, activeUntil, toldUntil })
    .onConflictDoUpdate({
      target: [p.tenantId, p.userId],
      set: {
        activeUntil,
        toldUntil: sql`case when ${p.activeUntil} > ${at} and ${p.toldUntil} > ${at}
          then ${p.toldUntil} else ${toldUntil.toISOString()} end`,
      },
      setWhere: and(
        eq(p.hidden, false),
        or(
          isNull(p.activeUntil),
          // A little under what a page waits, so that its next one always counts.
          lt(p.activeUntil, new Date(now + ACTIVE_MS - ACTIVE_AGAIN_MS + 30_000))
        )
      ),
    })
    .returning()
  // The time they had been told stands: they know.
  if (row?.toldUntil?.getTime() !== toldUntil.getTime()) return
  ctx.defer(() => nudgePresence(ctx, shown(row, new Date(now))))
  ctx.defer(async () => queueCheck(ctx, row))
}

async function change(
  ctx: RequestCtx,
  set: Partial<typeof messagingPresence.$inferInsert>,
  now: Date
): Promise<OwnPresence> {
  const p = messagingPresence
  const [row] = await ctx.db
    .insert(p)
    .values({ ...set, tenantId: ctx.tenantId, userId: ctx.userId })
    .onConflictDoUpdate({ target: [p.tenantId, p.userId], set })
    .returning()
  if (!row) throw new Error('A presence was not written')
  ctx.defer(() => nudgePresence(ctx, shown(row, now), { own: true }))
  return { hidden: row.hidden, status: statusOf(row, now) }
}

export async function setHidden(ctx: RequestCtx, { hidden }: SetHidden): Promise<OwnPresence> {
  await requireWorkspaceMember(ctx)
  const now = new Date()
  // Whoever turns it off is here now.
  const activeUntil = hidden ? null : new Date(now.getTime() + ACTIVE_MS)
  const toldUntil = hidden ? null : new Date(now.getTime() + TOLD_MS)
  const own = await change(ctx, { hidden, activeUntil, toldUntil }, now)
  ctx.defer(async () => queueCheck(ctx, { userId: ctx.userId, activeUntil, toldUntil }))
  return own
}

export async function setStatus(
  ctx: RequestCtx,
  { status }: z.output<typeof setStatusSchema>
): Promise<OwnPresence> {
  await requireWorkspaceMember(ctx)
  const now = new Date()
  if (status?.until && status.until <= now)
    ctx.badRequest('Choose a time that is still to come', 'status_in_the_past')
  return change(
    ctx,
    {
      statusEmoji: status ? (status.emoji ?? STATUS_EMOJI) : null,
      statusText: status?.text ?? null,
      statusUntil: status?.until ?? null,
    },
    now
  )
}
