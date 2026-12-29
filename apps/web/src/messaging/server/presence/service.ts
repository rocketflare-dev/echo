/** Who is active and what they say they are doing (`@rocketflare/shared/presence/index`). */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import {
  ACTIVE_AGAIN_MS,
  ACTIVE_MS,
  type OwnPresence,
  type PersonPresence,
  type Presence,
  type SetHidden,
  STATUS_EMOJI,
  type setStatusSchema,
} from '@rocketflare/shared/presence/index'
import { and, eq, gt, isNotNull, isNull, lt, or } from 'drizzle-orm'
import type { z } from 'zod'
import { messagingPresence } from '../../db/schema'
import { belongsToWorkspace, requireWorkspaceMember } from '../access'
import { toldAboutTo } from '../guests/rules'
import { nudgePresence } from '../nudges'

type Row = Pick<
  typeof messagingPresence.$inferSelect,
  'userId' | 'activeUntil' | 'statusEmoji' | 'statusText' | 'statusUntil'
>

/** One that has ended is none, though its row is still there. */
const statusOf = (row: Row, now: Date) =>
  row.statusEmoji !== null && (row.statusUntil === null || row.statusUntil > now)
    ? { emoji: row.statusEmoji, text: row.statusText ?? '', until: row.statusUntil }
    : null

const shown = (row: Row, now: Date): PersonPresence => ({
  userId: row.userId,
  activeFor: Math.max(0, (row.activeUntil?.getTime() ?? 0) - now.getTime()),
  status: statusOf(row, now),
})

export async function getPresence(ctx: RequestCtx): Promise<Presence> {
  await requireWorkspaceMember(ctx)
  const p = messagingPresence
  const now = new Date()
  const found = await ctx.db
    .select({
      userId: p.userId,
      hidden: p.hidden,
      activeUntil: p.activeUntil,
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
 * Written, and told to the others, only when what is known is about to run out: each tab and device of
 * theirs says it by itself. Nothing is kept of someone who appears offline.
 */
export async function sayActive(ctx: RequestCtx): Promise<void> {
  await requireWorkspaceMember(ctx)
  const p = messagingPresence
  const now = Date.now()
  const activeUntil = new Date(now + ACTIVE_MS)
  const [row] = await ctx.db
    .insert(p)
    .values({ tenantId: ctx.tenantId, userId: ctx.userId, activeUntil })
    .onConflictDoUpdate({
      target: [p.tenantId, p.userId],
      set: { activeUntil },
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
  if (row) ctx.defer(() => nudgePresence(ctx, shown(row, new Date(now))))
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
  return change(ctx, { hidden, activeUntil }, now)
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
