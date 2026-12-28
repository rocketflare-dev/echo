/**
 * `messaging.notice`: read what a conversation said, once it has gone quiet (`@rocketflare/shared/signals-reading`).
 *
 * Three steps: take the stretch (`stretch.ts`), ask Clef about it in one call, write what was found (`keep.ts`). A call
 * that fails leaves the marks as they were, and the hourly sweep (`sweep.ts`) tries again for a few days.
 */
import { tenantDatabase, transaction } from '@rocketflare/kit-sdk/db'
import { nudgeEntity } from '@rocketflare/kit-sdk/events'
import { type JobCtx, type JobHandler, jobCtx } from '@rocketflare/kit-sdk/jobs'
import { stepRealtime } from '@rocketflare/kit-sdk/realtime-step'
import { tenants } from '@rocketflare/kit-sdk/schema-symbols'
import { NOTICE_JOB, type NoticePayload } from '@rocketflare/shared/signals-reading/index'
import { and, eq } from 'drizzle-orm'
import { messagingChannels } from '../../db/schema'
import { recordJob } from '../background/record'
import { isEchoConversation } from '../echo/conversation'
import type { Db } from '../store'
import { type Found, keepFound } from './keep'
import { nudgeNoticed } from './nudge'
import { askOfStretch, type ClefAsker, whichReplaced, YES } from './questions'
import { type Conversation, decisionsThatHold, type Stretch, takeStretch } from './stretch'

/** The newest decisions a new one is held against. */
const EARLIER_MAX = 20

async function ask(
  db: Db,
  asker: ClefAsker,
  channel: Conversation,
  { lines }: Stretch
): Promise<Found | null> {
  const where = channel.kind === 'dm' ? 'A direct message' : `#${channel.name ?? ''}`
  const chance = await askOfStretch(asker, where, lines)
  if (!chance) return null
  const decided = lines.flatMap(({ id, asks }, i) =>
    asks.includes('decision') && chance(i, 'decision') >= YES ? [{ id, i }] : []
  )
  const earlier = decided.length
    ? await decisionsThatHold(db, asker.tenantId, channel.id, EARLIER_MAX)
    : []
  const replaces = await Promise.all(
    decided.map(async ({ id, i }) => [id, await whichReplaced(asker, lines, i, earlier)] as const)
  )
  return {
    chance,
    replaces: new Map(replaces.flatMap(([id, earlierId]) => (earlierId ? [[id, earlierId]] : []))),
  }
}

async function notice(
  ctx: JobCtx,
  tenantId: string,
  channel: Conversation,
  payload: NoticePayload
): Promise<void> {
  const { db, config, platform, logger } = ctx
  const asker = { db, config, platform, tenantId, logger }
  const place = { tenantId, ...payload }
  const { stretch, ...taken } = await transaction(db, tx => takeStretch(tx, asker, channel, place))
  let { again } = taken
  if (stretch) {
    const found = await ask(db, asker, channel, stretch)
    if (!found) return
    const kept = await transaction(db, tx => keepFound(tx, channel, place, stretch, found))
    again = kept.again
    const step = stepRealtime(platform.realtime)
    await nudgeNoticed(
      {
        db,
        tenantId,
        realtime: step.realtime,
        nudge: entity => nudgeEntity(step.realtime, tenantId, entity),
      },
      channel,
      kept
    )
    await step.settle()
  }
  if (again !== undefined) await ctx.enqueue({ type: NOTICE_JOB, payload }, { delaySeconds: again })
}

/** The payload names no workspace, so the channel says which: every query after is that one's. */
export const handleNotice: JobHandler<typeof NOTICE_JOB> = async (job, raw) => {
  const ctx = jobCtx(raw)
  const { payload } = job
  const c = messagingChannels
  const [found] = await ctx.db
    .select({ tenantId: c.tenantId, id: c.id, kind: c.kind, name: c.name, dmKey: c.dmKey })
    .from(c)
    .innerJoin(tenants, and(eq(tenants.id, c.tenantId), eq(tenants.status, 'active')))
    .where(eq(c.id, payload.channelId))
  if (!found || isEchoConversation(found)) return
  const { tenantId, ...channel } = found
  const run = () =>
    notice({ ...ctx, db: tenantDatabase(ctx.db, tenantId) }, tenantId, channel, payload)
  // What is recorded is listed for owners and admins with its time, and the trace holds the channel's id. That much would
  // tell them when a private conversation was going on, so only a public channel's is.
  if (channel.kind === 'public')
    await recordJob(raw, NOTICE_JOB, { tenantId, channelId: channel.id }, run)
  else await run()
}
