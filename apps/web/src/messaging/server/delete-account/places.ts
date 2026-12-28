/**
 * Where an account being deleted still has something of messaging's or a stored file: every workspace,
 * the ones they have left too. Ids alone are read across workspaces; the work is one workspace's at a time.
 */
import { agentRuns, files } from '@rocketflare/kit-sdk/schema-symbols'
import { ECHO_AGENT } from '@rocketflare/shared/at-echo/index'
import { and, eq, isNull } from 'drizzle-orm'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { echoDmKey } from '../echo/conversation'
import type { Db } from '../store'

/** `db` names no workspace: the job's own handle. */
export async function workspacesWithTraces(db: Db, userId: string): Promise<string[]> {
  const m = messagingMessages
  const found = await Promise.all([
    db.selectDistinct({ id: m.tenantId }).from(m).where(eq(m.authorUserId, userId)),
    db.selectDistinct({ id: files.tenantId }).from(files).where(eq(files.ownerUserId, userId)),
    db
      .selectDistinct({ id: messagingChannels.tenantId })
      .from(messagingChannels)
      .where(eq(messagingChannels.dmKey, echoDmKey(userId))),
    db
      .selectDistinct({ id: agentRuns.tenantId })
      .from(agentRuns)
      .where(and(eq(agentRuns.requestedByUserId, userId), eq(agentRuns.agentKey, ECHO_AGENT))),
  ])
  return [...new Set(found.flat().map(row => row.id))].sort()
}

/** What must be gone before the account is, asked in the transaction that deletes it. */
export async function hasSomethingLeft(
  tx: Db,
  userId: string,
  deleteMessages: boolean
): Promise<boolean> {
  const [own] = await tx
    .select({ id: messagingChannels.id })
    .from(messagingChannels)
    .where(eq(messagingChannels.dmKey, echoDmKey(userId)))
    .limit(1)
  if (own || !deleteMessages) return Boolean(own)
  const [said] = await tx
    .select({ id: messagingMessages.id })
    .from(messagingMessages)
    .where(and(eq(messagingMessages.authorUserId, userId), isNull(messagingMessages.deletedAt)))
    .limit(1)
  return Boolean(said)
}
