/** Whether facts are kept from public channels: every member may know, owners and admins decide. */
import { transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import {
  type ChatFacts,
  MESSAGING_CHAT_FACTS_ENTITY,
  type SetChatFacts,
} from '@rocketflare/shared/pause-reading/index'
import { eq } from 'drizzle-orm'
import { messagingChatFacts, messagingFactReading } from '../../db/schema'
import { requireOwnerOrAdmin, requireWorkspaceMember } from '../access'
import { refuseGuest } from '../guests/rules'
import { type Db, workspaceRole } from '../store'
import { forgetStretches } from './stretch'

/** The kit's flag for keeping facts at all: `KNOWLEDGE_FACTS_FEATURE`. */
export const FACTS_FEATURE = 'knowledge-facts'

/** The workspace's own choice. The flag is asked beside it: a job reads it from the workspace. */
export async function chatFactsOn(db: Db, tenantId: string): Promise<boolean> {
  const [row] = await db
    .select({ on: messagingChatFacts.on })
    .from(messagingChatFacts)
    .where(eq(messagingChatFacts.tenantId, tenantId))
  return row?.on ?? true
}

async function current(ctx: RequestCtx): Promise<ChatFacts> {
  const [on, role] = await Promise.all([
    chatFactsOn(ctx.db, ctx.tenantId),
    workspaceRole(ctx.db, ctx),
  ])
  return {
    available: ctx.features.includes(FACTS_FEATURE),
    on,
    mayChange: role === 'owner' || role === 'admin',
  }
}

export async function getChatFacts(ctx: RequestCtx): Promise<ChatFacts> {
  await requireWorkspaceMember(ctx)
  refuseGuest(ctx, 'What Echo keeps belongs to the workspace’s own people')
  return current(ctx)
}

export async function setChatFacts(ctx: RequestCtx, { on }: SetChatFacts): Promise<ChatFacts> {
  await requireOwnerOrAdmin(ctx, 'Only an owner or admin can change this')
  const { tenantId, userId } = ctx
  await transaction(ctx.db, async tx => {
    // The reading job takes this row too, so none that saw it on writes after this.
    await tx
      .insert(messagingChatFacts)
      .values({ tenantId, on, changedByUserId: userId })
      .onConflictDoUpdate({
        target: messagingChatFacts.tenantId,
        set: { on, changedByUserId: userId },
      })
    // Either way nothing is left waiting: what is said while it is off is never read.
    await tx.delete(messagingFactReading).where(eq(messagingFactReading.tenantId, tenantId))
    if (!on) await forgetStretches(tx, tenantId)
  })
  ctx.nudge(MESSAGING_CHAT_FACTS_ENTITY)
  if (!on) ctx.nudge('knowledge')
  return current(ctx)
}
