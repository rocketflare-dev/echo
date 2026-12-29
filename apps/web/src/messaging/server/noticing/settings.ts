/**
 * The switches of what Echo notices (`@rocketflare/shared/signals-reading`): the workspace's, and each person's own.
 * No row means on.
 */
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import {
  ANSWERS_A_DAY_DEFAULT,
  type SetWorkspaceNoticing,
} from '@rocketflare/shared/signals-reading/index'
import { and, eq, ne, sql } from 'drizzle-orm'
import { messagingChannelMembers, messagingNoticing, messagingOwnNoticing } from '../../db/schema'
import { belongsToWorkspace } from '../access'
import type { Db } from '../store'

export async function workspaceNoticing(
  db: Db,
  tenantId: string
): Promise<Required<SetWorkspaceNoticing>> {
  const n = messagingNoticing
  const [row] = await db
    .select({
      home: n.home,
      decisions: n.decisions,
      earlierAnswers: n.earlierAnswers,
      answerSureness: n.answerSureness,
      answersADay: n.answersADay,
    })
    .from(n)
    .where(eq(n.tenantId, tenantId))
  return (
    row ?? {
      home: true,
      decisions: true,
      earlierAnswers: true,
      answerSureness: 'balanced',
      answersADay: ANSWERS_A_DAY_DEFAULT,
    }
  )
}

export async function ownNoticing(
  db: Db,
  tenantId: string,
  userId: string
): Promise<{ home: boolean; earlierAnswers: boolean }> {
  const n = messagingOwnNoticing
  const [row] = await db
    .select({ home: n.home, earlierAnswers: n.earlierAnswers })
    .from(n)
    .where(and(eq(n.tenantId, tenantId), eq(n.userId, userId)))
  return row ?? { home: true, earlierAnswers: true }
}

/** The people in a conversation now whose Home may be read for: no guest, no visiting platform admin, nobody who turned it off. None where the workspace did. */
export async function homeReaders(db: Db, tenantId: string, channelId: string): Promise<string[]> {
  const m = messagingChannelMembers
  const n = messagingOwnNoticing
  const w = messagingNoticing
  const found = await db
    .select({ userId: m.userId })
    .from(m)
    .innerJoin(
      tenantUsers,
      and(
        eq(tenantUsers.tenantId, m.tenantId),
        eq(tenantUsers.userId, m.userId),
        belongsToWorkspace,
        ne(tenantUsers.role, GUEST_ROLE)
      )
    )
    .leftJoin(n, and(eq(n.tenantId, m.tenantId), eq(n.userId, m.userId)))
    .leftJoin(w, eq(w.tenantId, m.tenantId))
    .where(
      and(
        eq(m.tenantId, tenantId),
        eq(m.channelId, channelId),
        sql`coalesce(${n.home}, true) and coalesce(${w.home}, true)`
      )
    )
  return found.map(one => one.userId)
}
