/** Turning what Echo notices on and off (`@rocketflare/shared/signals-reading`): the workspace's switches, and a person's own. */
import { transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { messagingDecisionsEntity } from '@rocketflare/shared/decisions/index'
import { MESSAGING_HOME_ENTITY } from '@rocketflare/shared/home/index'
import {
  MESSAGING_NOTICING_ENTITY,
  type Noticing,
  type SetOwnNoticing,
  type SetWorkspaceNoticing,
} from '@rocketflare/shared/signals-reading/index'
import { and, eq, inArray } from 'drizzle-orm'
import {
  messagingDecisions,
  messagingHomeItems,
  messagingNoticing,
  messagingOwnNoticing,
} from '../../db/schema'
import { requireOwnerOrAdmin, requireWorkspaceMember } from '../access'
import { refuseGuest } from '../guests/rules'
import { workspaceRole } from '../store'
import { holdPerson, holdWorkspace } from './locks'
import { READ_KINDS } from './note'
import { nudgeHome, nudgeOwnSwitches } from './nudge'
import { ownNoticing, workspaceNoticing } from './settings'

const NOT_FOR_GUESTS = 'What Echo notices is for the workspace’s own people'

async function current(ctx: RequestCtx): Promise<Noticing> {
  const { db, tenantId, userId } = ctx
  const { clefIsThere } = await import('@rocketflare/kit-ai/decisions/clef-only')
  const [workspace, mine, role] = await Promise.all([
    workspaceNoticing(db, tenantId),
    ownNoticing(db, tenantId, userId),
    workspaceRole(db, ctx),
  ])
  return {
    available: clefIsThere(ctx),
    workspace: { ...workspace, mayChange: role === 'owner' || role === 'admin' },
    mine,
  }
}

export async function getNoticing(ctx: RequestCtx): Promise<Noticing> {
  await requireWorkspaceMember(ctx)
  refuseGuest(ctx, NOT_FOR_GUESTS)
  return current(ctx)
}

export async function setWorkspaceNoticing(
  ctx: RequestCtx,
  { home, decisions, earlierAnswers, answerSureness, answersADay }: SetWorkspaceNoticing
): Promise<Noticing> {
  refuseGuest(ctx, NOT_FOR_GUESTS)
  await requireOwnerOrAdmin(ctx, 'Only an owner or admin can change this')
  const { tenantId, userId } = ctx
  const d = messagingDecisions
  const h = messagingHomeItems
  const gone = await transaction(ctx.db, async tx => {
    await holdWorkspace(tx, tenantId)
    const set = {
      ...(home !== undefined && { home }),
      ...(decisions !== undefined && { decisions }),
      ...(earlierAnswers !== undefined && { earlierAnswers }),
      ...(answerSureness !== undefined && { answerSureness }),
      ...(answersADay !== undefined && { answersADay }),
      changedByUserId: userId,
    }
    await tx
      .insert(messagingNoticing)
      .values({ tenantId, ...set })
      .onConflictDoUpdate({ target: messagingNoticing.tenantId, set })
    // Everyone's: nobody's own switch outlasts the workspace's.
    if (home === false)
      await tx.delete(h).where(and(eq(h.tenantId, tenantId), inArray(h.kind, READ_KINDS)))
    if (decisions !== false) return []
    return tx
      .delete(d)
      .where(and(eq(d.tenantId, tenantId), eq(d.state, 'suggested')))
      .returning({ channelId: d.channelId })
  })
  ctx.nudge(MESSAGING_NOTICING_ENTITY)
  if (home !== undefined) ctx.nudge(MESSAGING_HOME_ENTITY)
  // Only public channels have suggestions, so naming one tells nobody anything.
  for (const channelId of new Set(gone.map(one => one.channelId)))
    ctx.nudge(messagingDecisionsEntity(channelId))
  return current(ctx)
}

export async function setOwnNoticing(
  ctx: RequestCtx,
  { home, earlierAnswers }: SetOwnNoticing
): Promise<Noticing> {
  await requireWorkspaceMember(ctx)
  refuseGuest(ctx, NOT_FOR_GUESTS)
  const { tenantId, userId } = ctx
  const h = messagingHomeItems
  const o = messagingOwnNoticing
  await transaction(ctx.db, async tx => {
    await holdPerson(tx, tenantId, userId)
    const set = {
      ...(home !== undefined && { home }),
      ...(earlierAnswers !== undefined && { earlierAnswers }),
      updatedAt: new Date(),
    }
    await tx
      .insert(o)
      .values({ tenantId, userId, ...set })
      .onConflictDoUpdate({ target: [o.tenantId, o.userId], set })
    if (home === false)
      await tx
        .delete(h)
        .where(and(eq(h.tenantId, tenantId), eq(h.userId, userId), inArray(h.kind, READ_KINDS)))
  })
  nudgeOwnSwitches(ctx, userId)
  if (home !== undefined) nudgeHome(ctx, [userId])
  return current(ctx)
}
